// Runs the shared A-E book-club contract twice from clean storage against the
// Workflow arm. A/B/C/E run in child processes; D starts a child, SIGKILLs it
// at the persisted prefix, reopens the same SQLite file without a new user
// send, then opens it a second time. Inspection uses node:sqlite directly.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const results = path.join(root, 'results')
const passes = [1, 2]
const phaseTimeout = 30_000

const seedPrompt = 'Which book?'
const seedAnswer = 'The Glass Orchard.'
const meetingPrompt = 'When is the club meeting?'
const meetingAnswer = 'Tuesday at seven.'
const sidePrompt = 'What is the title?'
const sideAnswer = 'Side: The Glass Orchard.'
const followUpPrompt = 'Still there?'
const followUpAnswer = 'Yes.'

const argv = process.argv.slice(2)
const clean = argv.includes('--clean')

mkdirSync(results, { recursive: true })
if (clean) {
  for (const pass of passes) rmSync(path.join(results, `pass${pass}`), { recursive: true, force: true })
  rmSync(path.join(results, 'evidence.json'), { force: true })
  process.exit(0)
}

const countLines = (files) =>
  files.reduce((total, file) => total + readFileSync(file, 'utf8').split('\n').length - 1, 0)

const src = (file) => path.join(root, 'src', file)
const lineCounts = {
  application: countLines([src('workflow.ts'), src('store.ts')]),
  fixture: countLines([src('fixture.ts'), src('model.ts'), src('events.ts')]),
  harness: countLines([src('cases.ts'), src('main.ts')]),
  driver: countLines([path.join(root, 'scripts', 'run.mjs')])
}

const versionOf = (name) =>
  JSON.parse(readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version
const versions = {
  node: process.version,
  effect: versionOf('effect'),
  sqlite: versionOf('@effect/sql-sqlite-node'),
  tsx: versionOf('tsx'),
  typescript: versionOf('typescript')
}

const failures = []
const limitations = []
const check = (name, condition, detail) => {
  if (!condition) failures.push({ name, detail })
}
const limit = (caseName, behavior, detail) => {
  if (!limitations.some((item) => item.case === caseName && item.behavior === behavior)) {
    limitations.push({ case: caseName, behavior, detail })
  }
}

const inspect = (file) => {
  if (!existsSync(file)) return { tables: [], turns: [], messages: [], cluster: null }
  const db = new DatabaseSync(file, { timeout: 2000 })
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row.name)
    const turns = tables.includes('turn')
      ? db
          .prepare(
            `SELECT chat_id AS chatId, id, prompt, status,
                    provider_attempts AS providerAttempts,
                    execution_id AS executionId,
                    stop_requested AS stopRequested
             FROM turn ORDER BY chat_id, seq`
          )
          .all()
          .map((row) => ({
            chatId: row.chatId,
            id: row.id,
            prompt: row.prompt,
            status: row.status,
            providerAttempts: Number(row.providerAttempts),
            executionId: row.executionId,
            stopRequested: Number(row.stopRequested)
          }))
      : []
    const messages = tables.includes('message')
      ? db
          .prepare(
            `SELECT chat_id AS chatId, turn_id AS turnId, seq, role, text
             FROM message ORDER BY chat_id, turn_id, seq`
          )
          .all()
          .map((row) => ({
            chatId: row.chatId,
            turnId: row.turnId,
            seq: Number(row.seq),
            role: row.role,
            text: row.text
          }))
      : []
    let cluster = null
    if (tables.includes('cluster_messages')) {
      try {
        const total = Number(
          db.prepare('SELECT count(*) AS n FROM cluster_messages').get().n
        )
        const unanswered = Number(
          db
            .prepare(
              `SELECT count(*) AS n FROM cluster_messages m
               WHERE NOT EXISTS (
                 SELECT 1 FROM cluster_replies r WHERE r.request_id = m.request_id
               )`
            )
            .get().n
        )
        cluster = { messages: total, unanswered }
      } catch {
        cluster = { messages: null, unanswered: null }
      }
    }
    return { tables, turns, messages, cluster }
  } finally {
    db.close()
  }
}

const runChild = (caseName, phase, db, options = {}) =>
  new Promise((resolve) => {
    const release = path.join(path.dirname(db), `${caseName}.release`)
    rmSync(release, { force: true })
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', 'src/main.ts', caseName, phase, db, release],
      {
        cwd: root,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          NODE_NO_WARNINGS: '1',
          SPIKE_PROCESS: phase,
          SPIKE_CASE: caseName
        }
      }
    )
    const events = []
    const stderr = []
    let triggered = null
    let killed = null
    let timedOut = false
    const started = Date.now()
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, options.timeout ?? phaseTimeout)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      process.stdout.write(`  ${caseName}/${phase} ${line}\n`)
      let parsed
      try {
        parsed = JSON.parse(line)
      } catch {
        return
      }
      events.push(parsed)
      if (options.trigger && triggered === null && options.trigger(parsed)) {
        triggered = { event: parsed.event, ms: parsed.ms }
        writeFileSync(release, 'release\n')
      }
      if (options.killOn && killed === null && options.killOn(parsed)) {
        killed = { event: parsed.event, ms: parsed.ms, inspection: inspect(db) }
        child.kill('SIGKILL')
      }
    })
    child.stderr.on('data', (chunk) => stderr.push(chunk.toString()))
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      writeFileSync(
        path.join(path.dirname(db), `${caseName}-${phase}.jsonl`),
        events.map((event) => JSON.stringify(event)).join('\n') + '\n'
      )
      resolve({
        events,
        code,
        signal,
        stderr: stderr.join('').trim(),
        triggered,
        killed,
        timedOut,
        durationMs: Date.now() - started
      })
    })
  })

const last = (events, name, predicate = () => true) => {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].event === name && predicate(events[i])) return events[i]
  }
  return undefined
}
const modelCalls = (events) => events.filter((event) => event.event === 'model.call')
const callsFor = (events, prompt) => modelCalls(events).filter((call) => call.prompt === prompt)
const normalizeCall = (call) => ({
  process: call.process,
  kind: call.kind,
  prompt: call.prompt,
  input: call.input
})
const hasText = (history, role, text) =>
  history.some((message) => message.role === role && message.text === text)
const countText = (history, role, text) =>
  history.filter((message) => message.role === role && message.text === text).length
const historyTexts = (history) => history.map((message) => `${message.role}:${message.text}`)
const expectHistory = (label, history, expected) => {
  check(
    `${label}: history roles and texts`,
    JSON.stringify(historyTexts(history)) === JSON.stringify(expected),
    historyTexts(history)
  )
}
const meetingTurn = (snapshot) => snapshot.turns.find((turn) => turn.id === 'meeting') ?? null
const assistantTexts = (snapshot, turnId) =>
  snapshot.messages
    .filter((message) => message.turnId === turnId && message.role === 'assistant')
    .map((message) => message.text)
const isPrefix = (event) => event.event === 'prefix'
const isDetached = (event) => event.event === 'reader.detached'
const isStopped = (event) => event.event === 'stopped'
const isBlockedSnapshot = (event) => event.event === 'blocked' && event.display !== undefined
const noError = (label, run) => {
  check(`${label}: exited 0`, run.code === 0 && run.signal === null, {
    code: run.code,
    signal: run.signal,
    stderr: run.stderr
  })
  check(`${label}: did not time out`, !run.timedOut, run.timedOut)
  check(`${label}: no error event`, !run.events.some((event) => event.event === 'error'), run.stderr)
}

const caseResult = (startedAt, before, observed) => ({
  wallMs: Date.now() - startedAt,
  ok: failures.length === before,
  failures: failures.slice(before),
  observed
})

const runA = async (dir) => {
  const started = Date.now()
  const before = failures.length
  const db = path.join(dir, 'A.sqlite')
  const run = await runChild('A', 'run', db, { trigger: isPrefix })
  noError('A run', run)
  const prefix = last(run.events, 'prefix')
  const answer = last(run.events, 'answer')
  const history = answer?.history ?? []
  const meetingCalls = callsFor(run.events, meetingPrompt)
  check('A: prefix is exactly Tuesday', prefix?.text === 'Tuesday', prefix)
  check('A: prefix is streaming', prefix?.status === 'streaming', prefix?.status)
  check(
    'A: one ordered answer',
    answer?.display?.text === meetingAnswer && answer?.display?.status === 'complete',
    answer?.display
  )
  expectHistory('A', history, [
    `user:${seedPrompt}`,
    `assistant:${seedAnswer}`,
    `user:${meetingPrompt}`,
    `assistant:${meetingAnswer}`
  ])
  check('A: exactly one meeting stream', meetingCalls.length === 1 && meetingCalls[0].kind === 'stream', meetingCalls.length)
  check('A: exactly one completed answer', countText(history, 'assistant', meetingAnswer) === 1)
  check('A: meeting turn complete with one attempt', meetingTurn(answer ?? { turns: [] })?.status === 'complete' && meetingTurn(answer ?? { turns: [] })?.providerAttempts === 1, meetingTurn(answer ?? { turns: [] }))
  check('A: workflow reports complete', answer?.workflowState === 'complete', answer?.workflowState)
  return caseResult(started, before, {
    prefix: prefix?.text,
    prefixStatus: prefix?.status,
    finalText: answer?.display?.text,
    finalStatus: answer?.display?.status,
    workflowState: answer?.workflowState,
    history,
    turns: answer?.turns ?? [],
    meetingCalls: meetingCalls.length,
    completedAnswers: countText(history, 'assistant', meetingAnswer),
    modelCalls: modelCalls(run.events).map(normalizeCall)
  })
}

const runB = async (dir) => {
  const started = Date.now()
  const before = failures.length
  const db = path.join(dir, 'B.sqlite')
  const run = await runChild('B', 'run', db, { trigger: isDetached })
  noError('B run', run)
  const prefix = last(run.events, 'prefix')
  const detached = last(run.events, 'reader.detached')
  const reader2 = last(run.events, 'reader.final')
  const answer = last(run.events, 'answer')
  const history = answer?.history ?? []
  const meetingCalls = callsFor(run.events, meetingPrompt)
  check('B: first reader saw Tuesday', prefix?.text === 'Tuesday', prefix)
  check('B: first reader subscription stopped', detached?.stopped === true, detached)
  check('B: first reader polled at least twice', (detached?.readsAtDetach ?? 0) >= 2, detached)
  check('B: detached reader stopped polling', detached?.readsAfter === detached?.readsAtDetach, detached)
  check(
    'B: second reader saw the whole answer',
    reader2?.text === meetingAnswer && reader2?.status === 'complete',
    reader2
  )
  check('B: exactly one meeting stream', meetingCalls.length === 1, meetingCalls.length)
  check('B: no provider cancellation', !run.events.some((event) => event.event === 'provider.cancelled'))
  expectHistory('B', history, [
    `user:${seedPrompt}`,
    `assistant:${seedAnswer}`,
    `user:${meetingPrompt}`,
    `assistant:${meetingAnswer}`
  ])
  check('B: exactly one completed answer', countText(history, 'assistant', meetingAnswer) === 1)
  return caseResult(started, before, {
    first: prefix?.text,
    detached: {
      stopped: detached?.stopped,
      readsAtLeastTwo: (detached?.readsAtDetach ?? 0) >= 2,
      readsFrozen: detached?.readsAfter === detached?.readsAtDetach
    },
    reader2: { text: reader2?.text, status: reader2?.status },
    finalText: answer?.display?.text,
    history,
    turns: answer?.turns ?? [],
    meetingCalls: meetingCalls.length,
    completedAnswers: countText(history, 'assistant', meetingAnswer),
    modelCalls: modelCalls(run.events).map(normalizeCall)
  })
}

const runC = async (dir) => {
  const started = Date.now()
  const before = failures.length
  const db = path.join(dir, 'C.sqlite')
  const run = await runChild('C', 'run', db, { trigger: isStopped })
  const follow = await runChild('C', 'followup', db)
  noError('C run', run)
  noError('C followup', follow)
  const prefix = last(run.events, 'prefix')
  const stopped = last(run.events, 'stopped')
  const afterRelease = last(run.events, 'afterRelease')
  const exited = last(run.events, 'exited')
  const interruptProbe = last(run.events, 'interrupt.probe')
  const followUp = last(follow.events, 'followUp')
  const cancelled = run.events.filter((event) => event.event === 'provider.cancelled')
  const meetingCalls = callsFor(run.events, meetingPrompt)
  const followCalls = callsFor(follow.events, followUpPrompt)
  const nextInput = followCalls[0]?.input ?? []
  check('C: stopped at Tuesday', stopped?.display?.text === 'Tuesday' && stopped?.display?.status === 'stopped', stopped?.display)
  check('C: cancellation reached the provider', cancelled.length >= 1, cancelled)
  check('C: release produced no late suffix', afterRelease?.text === 'Tuesday' && afterRelease?.status === 'stopped', afterRelease)
  check('C: reopened history keeps the partial', hasText(afterRelease?.history ?? [], 'assistant', 'Tuesday'), afterRelease?.history)
  check('C: reopened history has no suffix', !hasText(afterRelease?.history ?? [], 'assistant', meetingAnswer))
  check('C: follow-up answer is Yes.', followUp?.answer === followUpAnswer, followUp?.answer)
  check('C: one meeting stream', meetingCalls.length === 1, meetingCalls.length)
  check('C: one follow-up stream', followCalls.length === 1, followCalls.length)
  check(
    'C: next model input keeps the question and excludes the partial',
    JSON.stringify(historyTexts(nextInput)) ===
      JSON.stringify([
        `user:${seedPrompt}`,
        `assistant:${seedAnswer}`,
        `user:${meetingPrompt}`,
        `user:${followUpPrompt}`
      ]),
    historyTexts(nextInput)
  )
  check('C: next model input has no late suffix', !hasText(nextInput, 'assistant', meetingAnswer))
  check('C: meeting turn stays stopped', meetingTurn(followUp ?? { turns: [] })?.status === 'stopped', meetingTurn(followUp ?? { turns: [] }))
  check('C: follow-up turn complete', followUp?.turns?.find((turn) => turn.id === 'followup')?.status === 'complete', followUp?.turns)
  check(
    'C: one completed follow-up answer',
    countText(followUp?.history ?? [], 'assistant', followUpAnswer) === 1 &&
      countText(followUp?.history ?? [], 'assistant', meetingAnswer) === 0
  )
  if (interruptProbe?.cancelled === 0) {
    limit('C', 'Workflow.interrupt alone did not cancel the blocked provider stream', {
      workflowState: interruptProbe?.workflowState,
      display: interruptProbe?.display,
      cancelled: interruptProbe?.cancelled
    })
  }
  return caseResult(started, before, {
    prefix: prefix?.text,
    stopped: { text: stopped?.display?.text, status: stopped?.display?.status },
    afterRelease: { text: afterRelease?.text, status: afterRelease?.status },
    interruptProbe: {
      cancelled: interruptProbe?.cancelled,
      workflowState: interruptProbe?.workflowState
    },
    workflowState: stopped?.workflowState,
    exited: { joined: exited?.joined, exit: exited?.exit },
    followUp: {
      answer: followUp?.answer,
      history: followUp?.history ?? [],
      turns: followUp?.turns ?? []
    },
    nextInput,
    meetingCalls: meetingCalls.length,
    followUpCalls: followCalls.length,
    completedMeetingAnswers: countText(followUp?.history ?? [], 'assistant', meetingAnswer),
    completedFollowUpAnswers: countText(followUp?.history ?? [], 'assistant', followUpAnswer),
    modelCalls: [...modelCalls(run.events), ...modelCalls(follow.events)].map(normalizeCall)
  })
}

const runE = async (dir) => {
  const started = Date.now()
  const before = failures.length
  const db = path.join(dir, 'E.sqlite')
  const run = await runChild('E', 'run', db, { trigger: isPrefix })
  noError('E run', run)
  const branch = last(run.events, 'branch')
  const answer = last(run.events, 'answer')
  const sideCall = callsFor(run.events, sidePrompt)[0]
  const mainCall = callsFor(run.events, meetingPrompt)[0]
  check('E: branch sees the seed', hasText(sideCall?.input ?? [], 'user', seedPrompt) && hasText(sideCall?.input ?? [], 'assistant', seedAnswer), sideCall?.input)
  check('E: branch input is the seed plus the side question', JSON.stringify(historyTexts(sideCall?.input ?? [])) === JSON.stringify([`user:${seedPrompt}`, `assistant:${seedAnswer}`, `user:${sidePrompt}`]), sideCall?.input)
  check('E: branch history ends with the side answer', hasText(branch?.history ?? [], 'assistant', sideAnswer), branch?.history)
  check('E: main input excludes the side question', !hasText(mainCall?.input ?? [], 'user', sidePrompt) && !hasText(mainCall?.input ?? [], 'assistant', sideAnswer), mainCall?.input)
  check('E: main input is the seed plus the meeting question', JSON.stringify(historyTexts(mainCall?.input ?? [])) === JSON.stringify([`user:${seedPrompt}`, `assistant:${seedAnswer}`, `user:${meetingPrompt}`]), mainCall?.input)
  check('E: main history excludes the side exchange', !hasText(answer?.history ?? [], 'user', sidePrompt) && !hasText(answer?.history ?? [], 'assistant', sideAnswer), answer?.history)
  expectHistory('E', answer?.history ?? [], [
    `user:${seedPrompt}`,
    `assistant:${seedAnswer}`,
    `user:${meetingPrompt}`,
    `assistant:${meetingAnswer}`
  ])
  check('E: branch and main have different executions', branch?.executionId !== answer?.executionId, { branch: branch?.executionId, main: answer?.executionId })
  check('E: exactly one side stream', callsFor(run.events, sidePrompt).length === 1)
  check('E: exactly one meeting stream', callsFor(run.events, meetingPrompt).length === 1)
  check('E: exactly one completed main answer', countText(answer?.history ?? [], 'assistant', meetingAnswer) === 1)
  return caseResult(started, before, {
    branch: {
      answer: branch?.answer,
      executionId: branch?.executionId,
      history: branch?.history ?? [],
      turns: branch?.turns ?? [],
      input: sideCall?.input ?? []
    },
    main: {
      prefix: answer?.prefix,
      finalText: answer?.display?.text,
      executionId: answer?.executionId,
      history: answer?.history ?? [],
      turns: answer?.turns ?? [],
      input: mainCall?.input ?? []
    },
    sideCalls: callsFor(run.events, sidePrompt).length,
    meetingCalls: callsFor(run.events, meetingPrompt).length,
    completedAnswers: countText(answer?.history ?? [], 'assistant', meetingAnswer),
    modelCalls: modelCalls(run.events).map(normalizeCall)
  })
}

const runD = async (dir) => {
  const started = Date.now()
  const before = failures.length
  const db = path.join(dir, 'D.sqlite')
  const start = await runChild('D', 'start', db, { killOn: isBlockedSnapshot })
  check('D: child was killed at the persisted prefix', start.killed !== null && start.signal === 'SIGKILL', {
    killed: start.killed,
    code: start.code,
    signal: start.signal,
    stderr: start.stderr
  })
  check('D: start did not time out', !start.timedOut, start.timedOut)
  const afterKill = start.killed?.inspection ?? { tables: [], turns: [], messages: [], cluster: null }
  const killedMeeting = meetingTurn(afterKill)
  check('D: before kill, Tuesday is stored', assistantTexts(afterKill, 'meeting').join('') === 'Tuesday', assistantTexts(afterKill, 'meeting'))
  check('D: before kill, the meeting turn is streaming', killedMeeting?.status === 'streaming', killedMeeting)
  check('D: before kill, one provider attempt is stored', killedMeeting?.providerAttempts === 1, killedMeeting)
  check('D: before kill, the meeting question appears once', countText(afterKill.messages.filter((m) => m.turnId === 'meeting' && m.role === 'user'), 'user', meetingPrompt) === 1, afterKill.messages)

  const reopen = await runChild('D', 'reopen', db, { trigger: isBlockedSnapshot })
  noError('D reopen', reopen)
  const swept = last(reopen.events, 'swept')
  const blocked = last(reopen.events, 'blocked', (event) => event.display !== undefined)
  const reopened = last(reopen.events, 'reopened')
  const reopenedMeeting = meetingTurn(reopened ?? { turns: [] })
  check('D: sweep labels the interrupted turn', swept?.display?.text === 'Tuesday' && swept?.display?.status === 'interrupted', swept?.display)
  check('D: sweep keeps one attempt', meetingTurn(swept ?? { turns: [] })?.providerAttempts === 1, meetingTurn(swept ?? { turns: [] }))
  check('D: the execution id is reused', swept?.executionId === swept?.expectedExecutionId, swept)
  check('D: a fresh poll is absent before reattach', swept?.workflowState === 'absent', swept?.workflowState)
  check('D: replay is blocked at Tuesday', blocked?.display?.text === 'Tuesday' && blocked?.display?.status === 'streaming', blocked?.display)
  check('D: replay stores a second attempt', meetingTurn(blocked ?? { turns: [] })?.providerAttempts === 2, meetingTurn(blocked ?? { turns: [] }))
  check('D: replay adds no new turn', (blocked?.turns ?? []).length === 2, blocked?.turns)
  check('D: replay adds no new meeting question', countText((blocked?.history ?? []).filter((m) => m.role === 'user'), 'user', meetingPrompt) === 1, blocked?.history)
  check('D: exactly one replay stream', callsFor(reopen.events, meetingPrompt).length === 1, callsFor(reopen.events, meetingPrompt).length)
  const replayCall = callsFor(reopen.events, meetingPrompt)[0]
  check(
    'D: replay input is the seed plus one meeting question',
    JSON.stringify(historyTexts(replayCall?.input ?? [])) ===
      JSON.stringify([`user:${seedPrompt}`, `assistant:${seedAnswer}`, `user:${meetingPrompt}`]),
    replayCall?.input
  )
  check('D: replay input excludes the partial', !hasText(replayCall?.input ?? [], 'assistant', 'Tuesday'))
  check(
    'D: recovery completes with one ordered answer',
    reopened?.display?.text === meetingAnswer && reopened?.display?.status === 'complete',
    reopened?.display
  )
  check('D: two attempts are stored after recovery', reopenedMeeting?.providerAttempts === 2, reopenedMeeting)
  check('D: exactly one completed answer', countText(reopened?.history ?? [], 'assistant', meetingAnswer) === 1, reopened?.history)
  check('D: no aborted fragment is left', JSON.stringify(assistantTexts(reopened ?? { messages: [] }, 'meeting')) === JSON.stringify([meetingAnswer]), assistantTexts(reopened ?? { messages: [] }, 'meeting'))
  check('D: workflow reports complete', reopened?.workflowState === 'complete', reopened?.workflowState)
  expectHistory('D', reopened?.history ?? [], [
    `user:${seedPrompt}`,
    `assistant:${seedAnswer}`,
    `user:${meetingPrompt}`,
    `assistant:${meetingAnswer}`
  ])

  const afterReopen = inspect(db)
  const verify = await runChild('D', 'verify', db)
  noError('D verify', verify)
  const verified = last(verify.events, 'verified')
  const afterVerify = inspect(db)
  check(
    'D: mailbox has no unanswered messages after recovery',
    afterReopen.cluster?.unanswered === 0,
    afterReopen.cluster
  )
  check(
    'D: second reopen leaves the mailbox unchanged',
    JSON.stringify(afterVerify.cluster) === JSON.stringify(afterReopen.cluster),
    { afterReopen: afterReopen.cluster, afterVerify: afterVerify.cluster }
  )
  check('D: second reopen keeps the answer', verified?.display?.text === meetingAnswer && verified?.display?.status === 'complete', verified?.display)
  check('D: second reopen makes no model call', modelCalls(verify.events).length === 0, modelCalls(verify.events))
  check('D: second reopen changes no history', JSON.stringify(verified?.history ?? []) === JSON.stringify(reopened?.history ?? []), verified?.history)
  check('D: second reopen changes no turn', JSON.stringify(verified?.turns ?? []) === JSON.stringify(reopened?.turns ?? []), verified?.turns)
  check('D: second reopen keeps two attempts', meetingTurn(verified ?? { turns: [] })?.providerAttempts === 2, meetingTurn(verified ?? { turns: [] }))

  const startCalls = callsFor(start.events, meetingPrompt)
  const reopenCalls = callsFor(reopen.events, meetingPrompt)
  const verifyCalls = callsFor(verify.events, meetingPrompt)
  check('D: one meeting call in the killed process', startCalls.length === 1, startCalls.length)
  check('D: one meeting call in the reopen process', reopenCalls.length === 1, reopenCalls.length)
  check('D: no meeting call in the second reopen', verifyCalls.length === 0, verifyCalls.length)
  check('D: two meeting calls across two processes', startCalls.length + reopenCalls.length + verifyCalls.length === 2, {
    start: startCalls.length,
    reopen: reopenCalls.length,
    verify: verifyCalls.length
  })
  check('D: one completed answer across processes', countText(reopened?.history ?? [], 'assistant', meetingAnswer) === 1)
  return caseResult(started, before, {
    afterKill: {
      display: { text: assistantTexts(afterKill, 'meeting').join(''), status: killedMeeting?.status },
      meeting: killedMeeting,
      history: afterKill.messages,
      cluster: afterKill.cluster
    },
    swept: {
      display: swept?.display,
      meeting: meetingTurn(swept ?? { turns: [] }),
      workflowState: swept?.workflowState,
      executionId: swept?.executionId
    },
    replay: {
      display: blocked?.display,
      meeting: meetingTurn(blocked ?? { turns: [] }),
      turns: blocked?.turns ?? [],
      history: blocked?.history ?? [],
      input: replayCall?.input ?? []
    },
    reopened: {
      display: reopened?.display,
      meeting: reopenedMeeting,
      history: reopened?.history ?? [],
      turns: reopened?.turns ?? [],
      workflowState: reopened?.workflowState
    },
    secondReopen: {
      display: verified?.display,
      meeting: meetingTurn(verified ?? { turns: [] }),
      history: verified?.history ?? [],
      turns: verified?.turns ?? [],
      calls: modelCalls(verify.events).length
    },
    callsByProcess: {
      start: startCalls.length,
      reopen: reopenCalls.length,
      verify: verifyCalls.length,
      total: startCalls.length + reopenCalls.length + verifyCalls.length
    },
    mailbox: {
      afterKill: afterKill.cluster,
      afterReopen: afterReopen.cluster,
      afterVerify: afterVerify.cluster
    },
    completedAnswers: countText(reopened?.history ?? [], 'assistant', meetingAnswer),
    partialBeforeKill: assistantTexts(afterKill, 'meeting').join(''),
    partialAfterReopen: blocked?.display?.text ?? '',
    modelCalls: [...modelCalls(start.events), ...modelCalls(reopen.events), ...modelCalls(verify.events)].map(normalizeCall)
  })
}

const passResults = []
for (const pass of passes) {
  const dir = path.join(results, `pass${pass}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  process.stdout.write(`\n=== pass ${pass} ===\n`)
  const started = Date.now()
  const beforePass = failures.length
  const cases = {}
  cases.A = await runA(dir)
  cases.B = await runB(dir)
  cases.C = await runC(dir)
  cases.E = await runE(dir)
  cases.D = await runD(dir)
  const passOk = failures.length === beforePass
  passResults.push({ pass, wallMs: Date.now() - started, ok: passOk, cases })
  process.stdout.write(
    `pass ${pass}: ${Object.entries(cases)
      .map(([name, result]) => `${name}=${result.ok ? 'pass' : 'FAIL'}`)
      .join(' ')} (${((Date.now() - started) / 1000).toFixed(1)} s)\n`
  )
}

const observations = (pass) =>
  Object.fromEntries(Object.entries(pass.cases).map(([name, result]) => [name, result.observed]))
check(
  'two passes: observations identical',
  JSON.stringify(observations(passResults[0])) === JSON.stringify(observations(passResults[1])),
  'normalized observations differ'
)

const summaryFor = (pass) => {
  const c = pass.cases
  return {
    A: `${c.A.observed.finalText} | ${c.A.observed.meetingCalls} meeting call | ${c.A.observed.completedAnswers} answer`,
    B: `${c.B.observed.reader2.text} | ${c.B.observed.meetingCalls} meeting call | ${c.B.observed.completedAnswers} answer`,
    C: `partial ${c.C.observed.stopped.text} (${c.C.observed.stopped.status}) | interrupt probe cancelled=${c.C.observed.interruptProbe.cancelled} | ${c.C.observed.meetingCalls + c.C.observed.followUpCalls} calls | follow-up ${c.C.observed.followUp.answer}`,
    D: `partial ${c.D.observed.partialBeforeKill} -> ${c.D.observed.reopened.display.text} | ${c.D.observed.callsByProcess.total} meeting calls across ${Object.values(c.D.observed.callsByProcess).filter((n) => n > 0).length - 1} processes | ${c.D.observed.completedAnswers} answer | second reopen ${c.D.observed.secondReopen.calls} calls`,
    E: `branch ${c.E.observed.branch.answer} | main ${c.E.observed.main.finalText} | ${c.E.observed.sideCalls + c.E.observed.meetingCalls} calls`
  }
}

const evidence = {
  spike: '07-workflow-chat',
  generatedAt: new Date().toISOString(),
  versions,
  lineCounts,
  contract: {
    seed: `${seedPrompt} / ${seedAnswer}`,
    meeting: `${meetingPrompt} -> ${meetingAnswer}`,
    side: `${sidePrompt} -> ${sideAnswer}`,
    followUp: `${followUpPrompt} -> ${followUpAnswer}`
  },
  passes: passResults.map((pass) => ({
    pass: pass.pass,
    wallMs: pass.wallMs,
    ok: pass.ok,
    cases: Object.fromEntries(
      Object.entries(pass.cases).map(([name, result]) => [
        name,
        { wallMs: result.wallMs, ok: result.ok, failures: result.failures, observed: result.observed }
      ])
    ),
    summary: summaryFor(pass)
  })),
  limitations,
  checks: { passed: failures.length === 0, failures }
}
writeFileSync(path.join(results, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n')

process.stdout.write('\n=== summary ===\n')
for (const pass of passResults) {
  const summary = summaryFor(pass)
  process.stdout.write(`pass ${pass.pass}\n`)
  for (const name of ['A', 'B', 'C', 'D', 'E']) process.stdout.write(`  ${name} ${summary[name]}\n`)
}
if (limitations.length > 0) {
  process.stdout.write('\nlimitations\n')
  for (const item of limitations) process.stdout.write(`  ${item.case}: ${item.behavior}\n`)
}
if (failures.length > 0) {
  process.stdout.write(`\nFAILED CHECKS\n${JSON.stringify(failures, null, 2)}\n`)
  process.exit(1)
}
process.stdout.write('\nall checks passed; two passes identical\n')
