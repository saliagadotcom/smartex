import { Chat, type Response } from 'effect/ai'
import { Cause, Effect, Exit, Fiber, Option, Ref, Stream } from 'effect'
import { existsSync } from 'node:fs'
import { event } from '../events.js'
import { followUpPrompt, meetingPrompt, sidePrompt, type TurnStatus } from '../fixture.js'
import { Arm, type ArmService } from './arm.js'

const statusOf = (exit: Exit.Exit<unknown, unknown>): TurnStatus =>
  Exit.isSuccess(exit) ? 'complete' : Cause.hasInterruptsOnly(exit.cause) ? 'stopped' : 'failed'

const withTimeout = <A>(label: string, effect: Effect.Effect<A>): Effect.Effect<A> =>
  effect.pipe(
    Effect.timeoutOption('10 seconds'),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.die(new Error(`${label} timeout`)),
        onSome: Effect.succeed
      })
    )
  )

const startTurn = (arm: ArmService, chat: Chat.Chat, turnId: string, prompt: string) =>
  Effect.gen(function*() {
    yield* arm.beginTurn(turnId, prompt)
    return yield* Stream.runForEach(arm.stream(chat, prompt), (part: Response.StreamPart<{}>) =>
      arm.onPart(turnId, part)
    ).pipe(
      Effect.onExit((exit) => arm.endTurn(turnId, statusOf(exit))),
      Effect.orDie,
      Effect.forkChild
    )
  })

const readPrefix = (arm: ArmService, readers: Ref.Ref<number>, turnId: string, name: string) =>
  withTimeout(
    `prefix ${name}`,
    Effect.gen(function*() {
      yield* Ref.update(readers, (n) => n + 1)
      event('reader.attached', { name, readers: yield* Ref.get(readers) })
      let text = ''
      while (text.length === 0) {
        const display = yield* arm.display(turnId)
        text = display.text
        if (text.length === 0) yield* Effect.sleep('5 millis')
      }
      event('prefix', { name, text })
      return text
    })
  ).pipe(
    Effect.ensuring(
      Effect.gen(function*() {
        yield* Ref.update(readers, (n) => n - 1)
        event('reader.detached', { name, readers: yield* Ref.get(readers) })
      })
    )
  )

const readFinal = (arm: ArmService, readers: Ref.Ref<number>, turnId: string, name: string) =>
  Effect.gen(function*() {
    yield* Ref.update(readers, (n) => n + 1)
    event('reader.attached', { name, readers: yield* Ref.get(readers) })
    const display = yield* arm.display(turnId)
    event('reader.final', { name, text: display.text, status: display.status })
    return display
  }).pipe(
    Effect.ensuring(
      Effect.gen(function*() {
        yield* Ref.update(readers, (n) => n - 1)
        event('reader.detached', { name, readers: yield* Ref.get(readers) })
      })
    )
  )

const waitRelease = (path: string) =>
  withTimeout(
    'release',
    Effect.gen(function*() {
      while (!existsSync(path)) {
        yield* Effect.sleep('10 millis')
      }
    })
  )

const finish = (fiber: Fiber.Fiber<unknown, unknown>) => Effect.exit(Fiber.join(fiber))

const snapshot = (arm: ArmService, chat: Chat.Chat) =>
  Effect.gen(function*() {
    const display = yield* arm.display('meeting')
    const history = yield* arm.history(chat)
    const turns = yield* arm.turns
    const attempts = yield* arm.attempts
    return { display, history, turns, attempts }
  })

const complete = (arm: ArmService, chat: Chat.Chat) =>
  Effect.gen(function*() {
    const readers = yield* Ref.make(0)
    const fiber = yield* startTurn(arm, chat, 'meeting', meetingPrompt)
    const prefix = yield* readPrefix(arm, readers, 'meeting', 'first')
    yield* finish(fiber)
    const result = yield* snapshot(arm, chat)
    event('answer', { case: 'A', prefix, ...result })
  })

const leave = (arm: ArmService, chat: Chat.Chat) =>
  Effect.gen(function*() {
    const readers = yield* Ref.make(0)
    const fiber = yield* startTurn(arm, chat, 'meeting', meetingPrompt)
    const first = yield* readPrefix(arm, readers, 'meeting', 'first')
    const detachedAt = yield* Ref.get(readers)
    yield* finish(fiber)
    const second = yield* readFinal(arm, readers, 'meeting', 'second')
    const result = yield* snapshot(arm, chat)
    event('answer', { case: 'B', first, detachedAt, reader2: second, ...result })
  })

const stop = (arm: ArmService, chat: Chat.Chat, releasePath: string) =>
  Effect.gen(function*() {
    const readers = yield* Ref.make(0)
    const fiber = yield* startTurn(arm, chat, 'meeting', meetingPrompt)
    const prefix = yield* readPrefix(arm, readers, 'meeting', 'first')
    yield* Fiber.interrupt(fiber)
    const stopped = yield* snapshot(arm, chat)
    event('stopped', { case: 'C', prefix, ...stopped })
    // Release after the stop: a live provider would now emit the suffix.
    yield* waitRelease(releasePath)
    yield* Effect.sleep('150 millis')
    const afterRelease = yield* arm.display('meeting')
    event('afterRelease', { text: afterRelease.text, status: afterRelease.status })
    const reopened = yield* arm.open
    const reopenedHistory = yield* arm.history(reopened)
    const reopenedTurns = yield* arm.turns
    event('reopened', { history: reopenedHistory, turns: reopenedTurns, attempts: yield* arm.attempts })
    yield* arm.beginTurn('followup', followUpPrompt)
    const response = yield* arm.generate(reopened, followUpPrompt)
    yield* arm.recordAnswer('followup', response.text)
    event('followUp', {
      answer: response.text,
      history: yield* arm.history(reopened),
      turns: yield* arm.turns
    })
  })

const side = (arm: ArmService, chat: Chat.Chat) =>
  Effect.gen(function*() {
    const branch = yield* arm.branch(chat)
    const response = yield* arm.generate(branch, sidePrompt)
    const branchHistory = yield* arm.history(branch)
    event('branch', { answer: response.text, history: branchHistory })
    const readers = yield* Ref.make(0)
    const fiber = yield* startTurn(arm, chat, 'meeting', meetingPrompt)
    const prefix = yield* readPrefix(arm, readers, 'meeting', 'first')
    yield* finish(fiber)
    const result = yield* snapshot(arm, chat)
    event('answer', { case: 'E', prefix, ...result })
  })

export const runCase = (name: 'A' | 'B' | 'C' | 'E', releasePath: string) =>
  Effect.gen(function*() {
    const arm = yield* Arm
    const chat = yield* arm.open
    yield* arm.seed(chat)
    event('seeded', { arm: arm.name, history: yield* arm.history(chat), turns: yield* arm.turns })
    if (name === 'A') yield* complete(arm, chat)
    else if (name === 'B') yield* leave(arm, chat)
    else if (name === 'C') yield* stop(arm, chat, releasePath)
    else yield* side(arm, chat)
  })

export const runRestartPhase = (phase: 'start' | 'reopen' | 'verify', releasePath: string) =>
  Effect.gen(function*() {
    const arm = yield* Arm
    const chat = yield* arm.open
    if (phase === 'start') {
      yield* arm.seed(chat)
      event('seeded', { arm: arm.name, history: yield* arm.history(chat), turns: yield* arm.turns })
      const readers = yield* Ref.make(0)
      yield* startTurn(arm, chat, 'meeting', meetingPrompt)
      const prefix = yield* readPrefix(arm, readers, 'meeting', 'first')
      event('blocked', {
        prefix,
        history: yield* arm.history(chat),
        turns: yield* arm.turns,
        attempts: yield* arm.attempts
      })
      yield* Effect.never
      return
    }
    const history = yield* arm.history(chat)
    const turns = yield* arm.turns
    const attempts = yield* arm.attempts
    event(phase === 'reopen' ? 'reopened' : 'verified', { history, turns, attempts })
  })
