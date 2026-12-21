import { Chat, LanguageModel } from 'effect/ai'
import { Cause, Duration, Effect, Exit, Fiber, Option, Ref } from 'effect'
import { existsSync } from 'node:fs'
import { event } from './events.js'
import {
  followUpPrompt,
  mainChat,
  meetingPrompt,
  seedPrompt,
  sideChat,
  sidePrompt,
  type DisplayView
} from './fixture.js'
import type { Control } from './model.js'
import { Store, type StoreService } from './store.js'
import { AnswerTurn } from './workflow.js'

type Phase = 'run' | 'followup' | 'start' | 'reopen' | 'verify'

const withTimeout = <A>(label: string, effect: Effect.Effect<A>, duration: Duration.Input = '20 seconds') =>
  effect.pipe(
    Effect.timeoutOption(duration),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.die(new Error(`${label} timeout`)),
        onSome: Effect.succeed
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
    }),
    '10 seconds'
  )

const waitDisplay = (
  store: StoreService,
  chatId: string,
  turnId: string,
  label: string,
  predicate: (display: DisplayView) => boolean
) =>
  withTimeout(
    label,
    Effect.gen(function*() {
      while (true) {
        const display = yield* store.display(chatId, turnId)
        if (predicate(display)) return display
        yield* Effect.sleep('10 millis')
      }
    })
  )

const waitStatus = (store: StoreService, chatId: string, turnId: string, status: string) =>
  waitDisplay(store, chatId, turnId, `${status} status`, (display) => display.status === status)

const waitRef = <A>(ref: Ref.Ref<A>, label: string, predicate: (value: A) => boolean) =>
  withTimeout(
    label,
    Effect.gen(function*() {
      while (true) {
        const value = yield* Ref.get(ref)
        if (predicate(value)) return value
        yield* Effect.sleep('5 millis')
      }
    })
  )

const calls = (control: Control) => Ref.get(control.calls)

const stateOf = (executionId: string) =>
  AnswerTurn.poll(executionId).pipe(
    Effect.map((result) =>
      Option.isNone(result)
        ? 'absent'
        : result.value._tag === 'Complete'
          ? Exit.isSuccess(result.value.exit)
            ? 'complete'
            : 'failed'
          : 'suspended'
    )
  )

const seed = (store: StoreService) =>
  Effect.gen(function*() {
    const turns = yield* store.loadTurns(mainChat)
    if (turns.length > 0) return
    const model = yield* LanguageModel.LanguageModel
    const chat = yield* Chat.empty
    const response = yield* chat
      .generateText({ prompt: seedPrompt })
      .pipe(Effect.provideService(LanguageModel.LanguageModel, model), Effect.orDie)
    yield* store.seed(seedPrompt, response.text)
  })

const startTurn = (
  store: StoreService,
  chatId: string,
  turnId: string,
  prompt: string
) =>
  Effect.gen(function*() {
    const payload = { chatId, turnId, prompt }
    const executionId = yield* AnswerTurn.executionId(payload)
    yield* store.beginTurn(chatId, turnId, prompt, executionId)
    return { payload, executionId }
  })

interface Reader {
  readonly fiber: Fiber.Fiber<void, never>
  readonly reads: Ref.Ref<number>
  readonly stopped: Ref.Ref<boolean>
}

// A reader is an application poll of the stored display. It is not a Workflow
// subscription, and interrupting it is not Stop.
const attachReader = (store: StoreService, chatId: string, turnId: string): Effect.Effect<Reader> =>
  Effect.gen(function*() {
    const reads = yield* Ref.make(0)
    const stopped = yield* Ref.make(false)
    const fiber = yield* Effect.gen(function*() {
      while (true) {
        yield* store.display(chatId, turnId)
        yield* Ref.update(reads, (n) => n + 1)
        yield* Effect.sleep('10 millis')
      }
    }).pipe(
      Effect.onInterrupt(() => Ref.set(stopped, true)),
      Effect.forkChild
    )
    return { fiber, reads, stopped }
  })

const snapshot = (store: StoreService, chatId: string, turnId: string) =>
  Effect.gen(function*() {
    return {
      display: yield* store.display(chatId, turnId),
      history: yield* store.history(chatId),
      turns: yield* store.loadTurns(chatId),
      messages: yield* store.loadMessages(chatId),
      attempts: yield* store.attempts(chatId)
    }
  })

const runComplete = (control: Control, releasePath: string) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* seed(store)
    const { payload, executionId } = yield* startTurn(store, mainChat, 'meeting', meetingPrompt)
    const fiber = yield* AnswerTurn.execute(payload).pipe(Effect.forkChild)
    const prefix = yield* waitDisplay(store, mainChat, 'meeting', 'prefix', (d) => d.text.length > 0)
    event('prefix', { text: prefix.text, status: prefix.status, executionId })
    yield* waitRelease(releasePath)
    yield* Fiber.join(fiber)
    yield* waitStatus(store, mainChat, 'meeting', 'complete')
    const state = yield* stateOf(executionId)
    event('answer', {
      case: 'A',
      prefix: prefix.text,
      workflowState: state,
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
  })

const runLeave = (control: Control, releasePath: string) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* seed(store)
    const { payload, executionId } = yield* startTurn(store, mainChat, 'meeting', meetingPrompt)
    const fiber = yield* AnswerTurn.execute(payload).pipe(Effect.forkChild)
    const reader = yield* attachReader(store, mainChat, 'meeting')
    yield* waitRef(reader.reads, 'reader frames', (n) => n >= 2)
    const prefix = yield* waitDisplay(store, mainChat, 'meeting', 'prefix', (d) => d.text.length > 0)
    event('prefix', { text: prefix.text, status: prefix.status, executionId })
    yield* Fiber.interrupt(reader.fiber)
    const stopped = yield* Ref.get(reader.stopped)
    const readsAtDetach = yield* Ref.get(reader.reads)
    yield* Effect.sleep('100 millis')
    const readsAfter = yield* Ref.get(reader.reads)
    event('reader.detached', {
      name: 'first',
      stopped,
      readsAtDetach,
      readsAfter
    })
    yield* waitRelease(releasePath)
    yield* Fiber.join(fiber)
    yield* waitStatus(store, mainChat, 'meeting', 'complete')
    const second = yield* store.display(mainChat, 'meeting')
    event('reader.final', { name: 'second', text: second.text, status: second.status })
    event('answer', {
      case: 'B',
      first: prefix.text,
      detached: { stopped, readsAtDetach, readsAfter },
      reader2: second,
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
  })

const runStop = (control: Control, releasePath: string) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* seed(store)
    const { payload, executionId } = yield* startTurn(store, mainChat, 'meeting', meetingPrompt)
    const fiber = yield* AnswerTurn.execute(payload).pipe(Effect.forkChild)
    const prefix = yield* waitDisplay(store, mainChat, 'meeting', 'prefix', (d) => d.text.length > 0)
    event('prefix', { text: prefix.text, status: prefix.status, executionId })
    // Probe the SDK path first: Workflow.interrupt writes a durable signal that
    // a blocked activity does not observe until it suspends.
    yield* AnswerTurn.interrupt(executionId)
    event('interrupt.requested', { executionId })
    yield* Effect.sleep('500 millis')
    const interruptProbe = {
      cancelled: yield* Ref.get(control.cancelled),
      workflowState: yield* stateOf(executionId),
      display: yield* store.display(mainChat, 'meeting')
    }
    event('interrupt.probe', { executionId, ...interruptProbe })
    // The application-owned stop flag races the provider stream.
    yield* store.requestStop(mainChat, 'meeting')
    event('stop.requested', { executionId })
    const cancelled = yield* waitRef(control.cancelled, 'provider cancellation', (n) => n > 0)
    const stopped = yield* waitStatus(store, mainChat, 'meeting', 'stopped')
    const state = yield* stateOf(executionId)
    event('stopped', {
      case: 'C',
      prefix: prefix.text,
      cancelled,
      interruptProbe,
      workflowState: state,
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
    // Release after the stop: a live provider would now emit the suffix.
    yield* waitRelease(releasePath)
    yield* Effect.sleep('150 millis')
    const afterRelease = yield* store.display(mainChat, 'meeting')
    event('afterRelease', {
      text: afterRelease.text,
      status: afterRelease.status,
      history: yield* store.history(mainChat)
    })
    const joined = yield* Effect.exit(Fiber.join(fiber)).pipe(Effect.timeoutOption('5 seconds'))
    event('exited', {
      joined: Option.isSome(joined),
      exit: Option.isNone(joined)
        ? 'timeout'
        : Exit.isSuccess(joined.value)
          ? 'success'
          : Cause.hasInterruptsOnly(joined.value.cause)
            ? 'interrupt'
            : 'failure'
    })
  })

const runFollowUp = (control: Control) =>
  Effect.gen(function*() {
    const store = yield* Store
    const turns = yield* store.loadTurns(mainChat)
    const meeting = turns.find((turn) => turn.id === 'meeting')
    if (meeting === undefined) return yield* Effect.die(new Error('no meeting turn'))
    const meetingDisplay = yield* store.display(mainChat, 'meeting')
    const { payload, executionId } = yield* startTurn(
      store,
      mainChat,
      'followup',
      followUpPrompt
    )
    const answer = yield* AnswerTurn.execute(payload)
    yield* waitStatus(store, mainChat, 'followup', 'complete')
    event('followUp', {
      case: 'C',
      answer,
      executionId,
      meeting: { turn: meeting, display: meetingDisplay },
      ...(yield* snapshot(store, mainChat, 'followup')),
      calls: yield* calls(control)
    })
  })

const runSide = (control: Control, releasePath: string) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* seed(store)
    yield* store.branch(mainChat, sideChat)
    const side = yield* startTurn(store, sideChat, 'side', sidePrompt)
    const sideText = yield* AnswerTurn.execute(side.payload)
    yield* waitStatus(store, sideChat, 'side', 'complete')
    event('branch', {
      case: 'E',
      answer: sideText,
      executionId: side.executionId,
      ...(yield* snapshot(store, sideChat, 'side')),
      calls: yield* calls(control)
    })
    const main = yield* startTurn(store, mainChat, 'meeting', meetingPrompt)
    const fiber = yield* AnswerTurn.execute(main.payload).pipe(Effect.forkChild)
    const prefix = yield* waitDisplay(store, mainChat, 'meeting', 'prefix', (d) => d.text.length > 0)
    event('prefix', { text: prefix.text, status: prefix.status, executionId: main.executionId })
    yield* waitRelease(releasePath)
    yield* Fiber.join(fiber)
    yield* waitStatus(store, mainChat, 'meeting', 'complete')
    event('answer', {
      case: 'E',
      prefix: prefix.text,
      executionId: main.executionId,
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
  })

const runRestartStart = (control: Control) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* seed(store)
    const { payload, executionId } = yield* startTurn(store, mainChat, 'meeting', meetingPrompt)
    yield* AnswerTurn.execute(payload).pipe(Effect.forkChild)
    const prefix = yield* waitDisplay(store, mainChat, 'meeting', 'prefix', (d) => d.text.length > 0)
    event('blocked', {
      case: 'D',
      prefix: prefix.text,
      executionId,
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
    yield* Effect.never
  })

const runRestartReopen = (control: Control, releasePath: string) =>
  Effect.gen(function*() {
    const store = yield* Store
    const turns = yield* store.loadTurns(mainChat)
    const meeting = turns.find((turn) => turn.id === 'meeting')
    if (meeting === undefined) return yield* Effect.die(new Error('no meeting turn'))
    const payload = { chatId: meeting.chatId, turnId: meeting.id, prompt: meeting.prompt }
    const executionId = yield* AnswerTurn.executionId(payload)
    const swept = yield* snapshot(store, mainChat, 'meeting')
    event('swept', {
      case: 'D',
      executionId,
      expectedExecutionId: meeting.executionId,
      workflowState: yield* stateOf(executionId),
      ...swept
    })
    // Re-attach by the same payload and execution id. No new user message and no
    // new turn row are written.
    yield* AnswerTurn.execute(payload, { discard: true })
    const replay = yield* withTimeout(
      'replay prefix',
      Effect.gen(function*() {
        while (true) {
          const display = yield* store.display(mainChat, 'meeting')
          const currentTurns = yield* store.loadTurns(mainChat)
          const current = currentTurns.find((turn) => turn.id === 'meeting')
          if (
            current !== undefined &&
            current.providerAttempts >= 2 &&
            display.text === 'Tuesday'
          ) {
            return { display, turns: currentTurns }
          }
          yield* Effect.sleep('10 millis')
        }
      })
    )
    event('blocked', {
      case: 'D',
      process: process.env.SPIKE_PROCESS ?? 'reopen',
      display: replay.display,
      executionId,
      history: yield* store.history(mainChat),
      turns: replay.turns,
      attempts: yield* store.attempts(mainChat),
      calls: yield* calls(control)
    })
    yield* waitRelease(releasePath)
    yield* waitStatus(store, mainChat, 'meeting', 'complete')
    const state = yield* stateOf(executionId)
    event('reopened', {
      case: 'D',
      executionId,
      workflowState: state,
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
  })

const runRestartVerify = (control: Control) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* Effect.sleep('1500 millis')
    event('verified', {
      case: 'D',
      ...(yield* snapshot(store, mainChat, 'meeting')),
      calls: yield* calls(control)
    })
  })

export const runCase = (
  name: 'A' | 'B' | 'C' | 'D' | 'E',
  phase: Phase,
  releasePath: string,
  control: Control
) =>
  Effect.gen(function*() {
    const store = yield* Store
    yield* store.migrate
    yield* store.sweep
    if (name === 'A') return yield* runComplete(control, releasePath)
    if (name === 'B') return yield* runLeave(control, releasePath)
    if (name === 'C') {
      return phase === 'followup'
        ? yield* runFollowUp(control)
        : yield* runStop(control, releasePath)
    }
    if (name === 'E') return yield* runSide(control, releasePath)
    if (phase === 'start') return yield* runRestartStart(control)
    if (phase === 'reopen') return yield* runRestartReopen(control, releasePath)
    return yield* runRestartVerify(control)
  })
