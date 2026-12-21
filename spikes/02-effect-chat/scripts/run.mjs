// Runs the shared A-E book-club contract twice from clean storage, once per
// arm. A/B/C/E run in one child process; D starts a child, SIGKILLs it at the
// blocked prefix, then reopens the same SQLite file in two new processes.
// Inspection uses node:sqlite directly, not the code under test.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const results = path.join(root, 'results')
const phaseTimeout = 30_000
const passes = [1, 2]
const arms = ['chat', 'app']
const simpleCases = ['A', 'B', 'C', 'E']

const seedPrompt = 'Which book?'
const seedAnswer = 'The Glass Orchard.'
const meetingPrompt = 'When is the club meeting?'
const meetingAnswer = 'Tuesday at seven.'
const sidePrompt = 'What is the title?'
const sideAnswer = 'Side: The Glass Orchard.'
const followUpPrompt = 'Still there?'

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

const appFiles = readdirSync(path.join(root, 'src', 'app'))
  .filter((file) => file.endsWith('.ts'))
  .map((file) => path.join(root, 'src', 'app', file))

const lineCounts = {
  application: countLines(appFiles),
  fixture: countLines([path.join(root, 'src', 'fixture.ts'), path.join(root, 'src', 'model.ts'), path.join(root, 'src', 'events.ts')]),
  entry: countLines([path.join(root, 'src', 'main.ts')]),
  driver: countLines([path.join(root, 'scripts', 'run.mjs')])
}

const versionOf = (name) => JSON.parse(readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version
const versions = {
  node: process.version,
  effect: versionOf('effect'),
  sqlite: versionOf('@effect/sql-sqlite-node'),
  tsx: versionOf('tsx'),
  typescript: versionOf('typescript')
}

const failures = []
const check = (name, condition, detail) => {
  if (!condition) failures.push({ name, detail })
}

let contractSink = []
const contract = (arm, caseName, verdict, reason) => {
  contractSink.push({ arm, case: caseName, verdict, reason })
}

const isPrefix = (event) => event.event === 'prefix' && event.name === 'first'
const isDetached = (event) => event.event === 'reader.detached' && event.name === 'first'
const isStopped = (event) => event.event === 'stopped'
const isBlockedCase = (event) => event.event === 'blocked' && event.history !== undefined

const inspectChat = (file) => {
  const db = new DatabaseSync(file, { timeout: 2000 })
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name)
    const rows = tables.includes('effect_persistence')
      ? db.prepare('SELECT store_id, id, value FROM effect_persistence').all()
      : []
    const value = rows[0]?.value ?? ''
    return {
      tables,
      rows: rows.map((row) => ({ store: row.store_id, id: row.id, bytes: Buffer.byteLength(row.value) })),
      hasSeedPrompt: value.includes(seedPrompt),
      hasSeedAnswer: value.includes(seedAnswer),
      hasMeetingPrompt: value.includes(meetingPrompt),
      hasPrefix: value.includes('Tuesday'),
      value
    }
  } finally {
    db.close()
  }
}

const inspectApp = (file) => {
  const db = new DatabaseSync(file, { timeout: 2000 })
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((row) => row.name)
    const turns = tables.includes('turn')
      ? db.prepare('SELECT id, prompt, status, provider_attempts AS providerAttempts FROM turn ORDER BY seq').all()
        .map((row) => ({ id: row.id, prompt: row.prompt, status: row.status, providerAttempts: Number(row.providerAttempts) }))
      : []
    const messages = tables.includes('message')
      ? db.prepare('SELECT turn_id AS turnId, seq, role, text FROM message ORDER BY turn_id, seq').all()
      : []
    const meeting = turns.find((turn) => turn.id === 'meeting') ?? null
    const meetingAssistant = messages
      .filter((message) => message.turnId === 'meeting' && message.role === 'assistant')
      .map((message) => message.text)
      .join('')
    return { tables, turns, messages, meeting, meetingAssistant }
  } finally {
    db.close()
  }
}

const runChild = (arm, caseName, phase, db, options = {}) =>
  new Promise((resolve) => {
    const release = path.join(path.dirname(db), `${arm}-${caseName}.release`)
    rmSync(release, { force: true })
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts', arm, caseName, phase, db, release], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NODE_NO_WARNINGS: '1' }
    })
    const events = []
    const stderr = []
    let triggered = null
    let killed = null
    let timedOut = false
    const started = Date.now()
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, phaseTimeout)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      process.stdout.write(`  ${arm}/${caseName}/${phase} ${line}\n`)
      let parsed
      try {
        parsed = JSON.parse(line)
      } catch {
        return
      }
      events.push(parsed)
      if (options.trigger && triggered === null && options.trigger(parsed)) {
        triggered = { event: parsed.event, ms: parsed.ms, text: parsed.text ?? parsed.prefix ?? null }
        writeFileSync(release, 'release\n')
      }
      if (options.killOn && killed === null && options.killOn(parsed)) {
        killed = { event: parsed.event, ms: parsed.ms, inspection: options.inspect ? options.inspect(db) : null }
        child.kill('SIGKILL')
      }
    })
    child.stderr.on('data', (chunk) => stderr.push(chunk.toString()))
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      writeFileSync(
        path.join(path.dirname(db), `${arm}-${caseName}-${phase}.jsonl`),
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

const last = (events, name) => {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].event === name) return events[i]
  }
  return undefined
}

const modelCalls = (events) => events.filter((event) => event.event === 'model.call')
const streamCalls = (events) => modelCalls(events).filter((event) => event.kind === 'stream')
const hasText = (history, role, text) => history.some((message) => message.role === role && message.text === text)
const countText = (history, role, text) => history.filter((message) => message.role === role && message.text === text).length
const historyTexts = (history) => history.map((message) => `${message.role}:${message.text}`)

const expectHistory = (label, history, expected) => {
  check(`${label}: history roles and texts`, JSON.stringify(historyTexts(history)) === JSON.stringify(expected), historyTexts(history))
}

const runSimpleCase = async (arm, caseName, db) => {
  const trigger =
    caseName === 'A' || caseName === 'E' ? isPrefix : caseName === 'B' ? isDetached : isStopped
  const run = await runChild(arm, caseName, 'run', db, { trigger })
  check(`${arm} ${caseName}: child exited 0`, run.code === 0 && run.signal === null, { code: run.code, signal: run.signal, stderr: run.stderr })
  check(`${arm} ${caseName}: did not time out`, !run.timedOut, run.timedOut)
  check(`${arm} ${caseName}: no error event`, !run.events.some((event) => event.event === 'error'), run.stderr)
  check(`${arm} ${caseName}: driver triggered the release`, run.triggered !== null, run.triggered)

  const seeded = last(run.events, 'seeded')
  check(`${arm} ${caseName}: seed history`, seeded !== undefined && hasText(seeded.history, 'user', seedPrompt) && hasText(seeded.history, 'assistant', seedAnswer), seeded?.history)

  if (caseName === 'A') {
    const prefix = last(run.events, 'prefix')
    const answer = last(run.events, 'answer')
    check(`${arm} A: prefix is Tuesday`, prefix?.text === 'Tuesday', prefix)
    check(`${arm} A: answer is complete`, answer?.display?.text === meetingAnswer && answer?.display?.status === 'complete', answer?.display)
    expectHistory(`${arm} A`, answer?.history ?? [], [
      `user:${seedPrompt}`,
      `assistant:${seedAnswer}`,
      `user:${meetingPrompt}`,
      `assistant:${meetingAnswer}`
    ])
    check(`${arm} A: exactly one meeting request`, countText(answer?.history ?? [], 'user', meetingPrompt) === 1, answer?.history)
    check(`${arm} A: exactly one meeting stream`, streamCalls(run.events).length === 1, streamCalls(run.events).length)
    contract(arm, 'A', 'pass', 'one ordered answer and one provider request')
  }

  if (caseName === 'B') {
    const answer = last(run.events, 'answer')
    check(`${arm} B: first reader saw Tuesday`, answer?.first === 'Tuesday', answer?.first)
    check(`${arm} B: first subscription ended`, answer?.detachedAt === 0, answer?.detachedAt)
    check(`${arm} B: second reader saw the full answer`, answer?.reader2?.text === meetingAnswer && answer?.reader2?.status === 'complete', answer?.reader2)
    check(`${arm} B: one meeting stream`, streamCalls(run.events).length === 1, streamCalls(run.events).length)
    const firstDetach = run.events.find(isDetached)
    const streamCall = streamCalls(run.events)[0]
    check(`${arm} B: the stream started before the reader detached`, streamCall !== undefined && firstDetach !== undefined && streamCall.ms <= firstDetach.ms, { streamCall, firstDetach })
    expectHistory(`${arm} B`, answer?.history ?? [], [
      `user:${seedPrompt}`,
      `assistant:${seedAnswer}`,
      `user:${meetingPrompt}`,
      `assistant:${meetingAnswer}`
    ])
    contract(arm, 'B', 'pass', 'generation outlived the reader and no second request was sent')
  }

  if (caseName === 'C') {
    const stopped = last(run.events, 'stopped')
    const cancelled = last(run.events, 'provider.cancelled')
    const afterRelease = last(run.events, 'afterRelease')
    const reopened = last(run.events, 'reopened')
    const followUp = last(run.events, 'followUp')
    const followCall = modelCalls(run.events).find((event) => event.kind === 'generate' && event.call === 3)
    check(`${arm} C: stopped at Tuesday`, stopped?.display?.text === 'Tuesday' && stopped?.display?.status === 'stopped', stopped?.display)
    check(`${arm} C: cancellation reached the provider`, cancelled !== undefined && cancelled.call === 2, cancelled)
    check(`${arm} C: release produced no late suffix`, afterRelease?.text === 'Tuesday' && afterRelease?.status === 'stopped', afterRelease)
    check(`${arm} C: reopened history keeps the partial`, hasText(reopened?.history ?? [], 'assistant', 'Tuesday'), reopened?.history)
    check(`${arm} C: reopened history has no suffix`, !hasText(reopened?.history ?? [], 'assistant', meetingAnswer), reopened?.history)
    check(`${arm} C: follow-up answer is Yes.`, followUp?.answer === 'Yes.', followUp)
    check(
      `${arm} C: next model input contains the partial`,
      followCall !== undefined && hasText(followCall.input, 'assistant', 'Tuesday') && hasText(followCall.input, 'user', followUpPrompt),
      followCall?.input
    )
    check(
      `${arm} C: next model input has no late suffix`,
      followCall !== undefined && !hasText(followCall.input, 'assistant', meetingAnswer),
      followCall?.input
    )
    const meetingTurn = (reopened?.turns ?? []).find((turn) => turn.id === 'meeting')
    if (arm === 'chat') {
      check('chat C: Chat keeps no turn label', meetingTurn === undefined, reopened?.turns)
      contract('chat', 'C', 'fail', 'partial text survives, but Chat persists no stopped label')
    } else {
      check('app C: meeting turn is stopped', meetingTurn?.status === 'stopped', reopened?.turns)
      contract('app', 'C', 'pass', 'partial is labeled stopped and the next turn is usable')
    }
  }

  if (caseName === 'E') {
    const branch = last(run.events, 'branch')
    const answer = last(run.events, 'answer')
    const branchCall = modelCalls(run.events).find((event) => event.kind === 'generate' && event.call === 2)
    const mainCall = streamCalls(run.events)[0]
    check(`${arm} E: branch answer`, branch?.answer === sideAnswer, branch)
    check(`${arm} E: branch history has the side exchange`, hasText(branch?.history ?? [], 'user', sidePrompt) && hasText(branch?.history ?? [], 'assistant', sideAnswer), branch?.history)
    check(`${arm} E: branch input sees the seed`, branchCall !== undefined && hasText(branchCall.input, 'user', seedPrompt) && hasText(branchCall.input, 'user', sidePrompt), branchCall?.input)
    check(`${arm} E: main answer is complete`, answer?.display?.text === meetingAnswer, answer?.display)
    check(`${arm} E: main history excludes the side question`, !hasText(answer?.history ?? [], 'user', sidePrompt), answer?.history)
    check(`${arm} E: main history excludes the side answer`, !hasText(answer?.history ?? [], 'assistant', sideAnswer), answer?.history)
    check(`${arm} E: main input excludes the side question`, mainCall !== undefined && !hasText(mainCall.input, 'user', sidePrompt), mainCall?.input)
    check(`${arm} E: main input excludes the side answer`, mainCall !== undefined && !hasText(mainCall.input, 'assistant', sideAnswer), mainCall?.input)
    check(`${arm} E: main input sees the seed and meeting question`, mainCall !== undefined && hasText(mainCall.input, 'user', seedPrompt) && hasText(mainCall.input, 'user', meetingPrompt), mainCall?.input)
    check(`${arm} E: exactly one meeting request`, countText(answer?.history ?? [], 'user', meetingPrompt) === 1, answer?.history)
    contract(arm, 'E', 'pass', 'branch saw the seed; main input and history excluded the side exchange')
  }

  return {
    arm,
    case: caseName,
    durationMs: run.durationMs,
    exit: { code: run.code, signal: run.signal },
    trigger: run.triggered,
    modelCalls: modelCalls(run.events),
    events: run.events
  }
}

const runRestart = async (arm, dir) => {
  const db = path.join(dir, `${arm}-D.sqlite`)
  for (const suffix of ['', '-wal', '-shm']) rmSync(db + suffix, { force: true })
  const start = await runChild(arm, 'D', 'start', db, {
    killOn: isBlockedCase,
    inspect: arm === 'chat' ? inspectChat : inspectApp
  })
  check(`${arm} D: killed the blocked child`, start.killed !== null, { killed: start.killed, timedOut: start.timedOut })
  check(`${arm} D: start produced no error event`, !start.events.some((event) => event.event === 'error'), start.stderr)
  const before = start.killed?.inspection ?? null

  if (arm === 'chat') {
    check('chat D: persisted store has the seed question', before?.hasSeedPrompt === true, before)
    check('chat D: persisted store has the seed answer', before?.hasSeedAnswer === true, before)
    check('chat D: persisted store has no meeting question', before?.hasMeetingPrompt === false, before)
    check('chat D: persisted store has no prefix', before?.hasPrefix === false, before)
  } else {
    check('app D: meeting turn was streaming', before?.meeting?.status === 'streaming', before?.meeting)
    check('app D: meeting turn counted one provider attempt', before?.meeting?.providerAttempts === 1, before?.meeting)
    check('app D: assistant prefix was persisted', before?.meetingAssistant === 'Tuesday', before?.meetingAssistant)
    check('app D: meeting question was persisted', before?.messages.some((m) => m.turnId === 'meeting' && m.role === 'user' && m.text === meetingPrompt) === true, before?.messages)
  }

  const reopen = await runChild(arm, 'D', 'reopen', db)
  const verify = await runChild(arm, 'D', 'verify', db)
  for (const [phase, run] of [['reopen', reopen], ['verify', verify]]) {
    check(`${arm} D ${phase}: exited 0`, run.code === 0 && run.signal === null, { code: run.code, signal: run.signal, stderr: run.stderr })
    check(`${arm} D ${phase}: no model call`, modelCalls(run.events).length === 0, modelCalls(run.events).length)
    check(`${arm} D ${phase}: no error event`, !run.events.some((event) => event.event === 'error'), run.stderr)
  }

  const reopened = last(reopen.events, 'reopened')
  const verified = last(verify.events, 'verified')
  check(`${arm} D: reopen and verify agree`, JSON.stringify(reopened?.history) === JSON.stringify(verified?.history) && JSON.stringify(reopened?.turns) === JSON.stringify(verified?.turns), { reopened, verified })

  if (arm === 'chat') {
    check('chat D: reopened history is the seed only', JSON.stringify(historyTexts(reopened?.history ?? [])) === JSON.stringify([`user:${seedPrompt}`, `assistant:${seedAnswer}`]), reopened?.history)
    check('chat D: Chat has no turn records', (reopened?.turns ?? []).length === 0, reopened?.turns)
    contract('chat', 'D', 'fail', 'process kill silently loses the meeting question and the prefix; no label, no replay')
  } else {
    expectHistory('app D', reopened?.history ?? [], [
      `user:${seedPrompt}`,
      `assistant:${seedAnswer}`,
      `user:${meetingPrompt}`,
      `assistant:Tuesday`
    ])
    const meetingTurn = (reopened?.turns ?? []).find((turn) => turn.id === 'meeting')
    check('app D: meeting turn is interrupted', meetingTurn?.status === 'interrupted', reopened?.turns)
    check('app D: meeting turn kept one provider attempt', meetingTurn?.providerAttempts === 1, meetingTurn)
    contract('app', 'D', 'pass', 'labeled interruption with the prefix preserved; no replay and a second reopen changed nothing')
  }

  return {
    arm,
    case: 'D',
    start: {
      durationMs: start.durationMs,
      exit: { code: start.code, signal: start.signal },
      before,
      modelCalls: modelCalls(start.events),
      events: start.events
    },
    reopen: { durationMs: reopen.durationMs, exit: { code: reopen.code, signal: reopen.signal }, events: reopen.events },
    verify: { durationMs: verify.durationMs, exit: { code: verify.code, signal: verify.signal }, events: verify.events }
  }
}

const normalize = (value) =>
  JSON.parse(
    JSON.stringify(value, (key, item) => {
      if (key === 'ms' || key === 'durationMs') return undefined
      if (typeof item === 'string') return item.replace(/id_[A-Za-z0-9]+/g, '<id>')
      return item
    })
  )

const allPasses = []
for (const pass of passes) {
  const dir = path.join(results, `pass${pass}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  process.stdout.write(`\n=== pass ${pass} ===\n`)
  const startedAt = new Date().toISOString()
  const started = Date.now()
  contractSink = []
  const passEvidence = { pass, startedAt, arms: {} }

  for (const arm of arms) {
    process.stdout.write(`\n--- ${arm} ---\n`)
    const cases = {}
    for (const caseName of simpleCases) {
      const db = path.join(dir, `${arm}-${caseName}.sqlite`)
      for (const suffix of ['', '-wal', '-shm']) rmSync(db + suffix, { force: true })
      cases[caseName] = await runSimpleCase(arm, caseName, db)
    }
    cases.D = await runRestart(arm, dir)
    passEvidence.arms[arm] = { cases }
  }

  passEvidence.finishedAt = new Date().toISOString()
  passEvidence.durationMs = Date.now() - started
  passEvidence.contracts = contractSink
  allPasses.push(passEvidence)
}

const comparison = JSON.stringify(normalize(allPasses[0].arms)) === JSON.stringify(normalize(allPasses[1].arms))
check('two passes produced identical observations', comparison, comparison)

const evidence = {
  spike: '02-effect-chat',
  generatedAt: new Date().toISOString(),
  versions,
  lineCounts,
  passes: allPasses,
  checks: { passed: failures.length === 0, failures }
}
writeFileSync(path.join(results, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n')

process.stdout.write('\n=== summary ===\n')
for (const pass of allPasses) {
  for (const arm of arms) {
    const cases = pass.arms[arm].cases
    const a = cases.A
    const b = cases.B
    const c = cases.C
    const d = cases.D
    const e = cases.E
    process.stdout.write(
      `${arm.padEnd(4)} A=${a.events.find((x) => x.event === 'answer')?.display.text ?? '-'} ` +
      `B=${b.events.find((x) => x.event === 'answer')?.reader2?.text ?? '-'} ` +
      `C=${c.events.find((x) => x.event === 'stopped')?.display.status ?? '-'} ` +
      `D=${d.reopen.events.find((x) => x.event === 'reopened')?.history.length ?? '-'} msgs ` +
      `E=${e.events.find((x) => x.event === 'answer')?.display.text ?? '-'}\n`
    )
  }
}
for (const row of allPasses[0].contracts) {
  process.stdout.write(`${row.case} ${row.arm.padEnd(4)} ${row.verdict.padEnd(4)} ${row.reason}\n`)
}
if (failures.length > 0) {
  process.stdout.write(`\nFAILED CHECKS\n${JSON.stringify(failures, null, 2)}\n`)
  process.exit(1)
}
process.stdout.write('\nall observations matched; two passes identical\n')
