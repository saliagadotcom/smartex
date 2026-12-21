// Runs one reading-list import per arm, SIGKILLs it after the fourth book starts,
// then inspects the same SQLite file from a fresh process. Inspection uses
// node:sqlite directly, not the code under test.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const results = path.join(root, 'results')
const killAt = 4
const phaseTimeout = 60_000

const argv = process.argv.slice(2)
const only = argv.includes('--arm') ? argv[argv.indexOf('--arm') + 1] : undefined
const clean = argv.includes('--clean')
const arms = only ? [only] : ['control', 'cluster', 'cluster-ephemeral', 'workflow']

mkdirSync(results, { recursive: true })
if (clean) {
  for (const file of ['control', 'cluster', 'cluster-ephemeral', 'workflow']) {
    for (const suffix of ['.sqlite', '.sqlite-wal', '.sqlite-shm', '.jsonl']) {
      rmSync(path.join(results, file + suffix), { force: true })
    }
  }
  rmSync(path.join(results, 'evidence.json'), { force: true })
  process.exit(0)
}

function runChild(arm, phase, db, { killAtAttempt } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts', arm, phase, db], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_NO_WARNINGS: '1' } })
    const events = []
    const stderr = []
    let attempts = 0
    let killedAt = null
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, phaseTimeout)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      process.stdout.write(`  ${arm}/${phase} ${line}\n`)
      let parsed
      try {
        parsed = JSON.parse(line)
      } catch {
        return
      }
      events.push(parsed)
      if (parsed.event === 'attempt') {
        attempts += 1
        if (killAtAttempt && attempts === killAtAttempt) {
          killedAt = { book: parsed.book, attempts }
          child.kill('SIGKILL')
        }
      }
    })
    child.stderr.on('data', (chunk) => stderr.push(chunk.toString()))
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      writeFileSync(path.join(results, `${arm}-${phase}.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + '\n')
      resolve({ events, code, signal, killedAt, timedOut, stderr: stderr.join('').trim() })
    })
  })
}

function inspect(file) {
  if (!existsSync(file)) return { tables: [], books: [], attempts: [], import: null, cluster: null }
  const db = new DatabaseSync(file)
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name)
    const has = (name) => tables.includes(name)
    const books = has('reading_list')
      ? db.prepare('SELECT id, status, rating FROM reading_list ORDER BY id').all()
        .map((r) => ({ id: r.id, status: r.status, rating: r.rating }))
      : []
    const attempts = has('reading_attempt')
      ? db.prepare('SELECT book_id, count(*) AS n FROM reading_attempt GROUP BY book_id ORDER BY book_id').all()
        .map((r) => ({ book: r.book_id, n: Number(r.n) }))
      : []
    const importRow = has('reading_import')
      ? db.prepare("SELECT status, done, total, reason FROM reading_import WHERE id = 'control'").get() ?? null
      : null
    let cluster = null
    if (has('cluster_messages')) {
      const total = Number(db.prepare('SELECT count(*) AS n FROM cluster_messages').get().n)
      const unanswered = Number(db.prepare(`
        SELECT count(*) AS n FROM cluster_messages m
        WHERE NOT EXISTS (SELECT 1 FROM cluster_replies r WHERE r.request_id = m.request_id)
      `).get().n)
      cluster = { messages: total, unanswered }
    }
    return { tables, books, attempts, import: importRow, cluster }
  } finally {
    db.close()
  }
}

const failures = []
function check(name, condition, detail) {
  if (!condition) failures.push({ name, detail })
}

const totalAttempts = (snapshot) => snapshot.attempts.reduce((sum, row) => sum + row.n, 0)
const attemptFor = (snapshot, book) => snapshot.attempts.find((row) => row.book === book)?.n ?? 0

const evidence = { spike: '05-effect-fundamentals', generatedAt: new Date().toISOString(), killAt, arms: {} }

for (const arm of arms) {
  const db = path.join(results, `${arm}.sqlite`)
  for (const suffix of ['', '-wal', '-shm']) rmSync(db + suffix, { force: true })
  process.stdout.write(`\n=== ${arm} ===\n`)

  const start = await runChild(arm, 'start', db, { killAtAttempt: killAt })
  const afterKill = inspect(db)
  check(`${arm}: killed at book ${killAt}`, start.killedAt?.book === `b0${killAt}`, start.killedAt)
  check(`${arm}: three books after kill`, afterKill.books.length === 3, afterKill.books.length)
  check(`${arm}: four attempts after kill`, totalAttempts(afterKill) === 4, totalAttempts(afterKill))

  const resume = await runChild(arm, 'resume', db)
  const afterResume = inspect(db)

  const verify = await runChild(arm, 'verify', db)
  const afterVerify = inspect(db)

  if (arm === 'control') {
    check('control: import is running after kill', afterKill.import?.status === 'running', afterKill.import)
    check('control: done is three after kill', afterKill.import?.done === 3, afterKill.import?.done)
    check('control: still three books after restart', afterResume.books.length === 3, afterResume.books.length)
    check('control: import swept to interrupted', afterResume.import?.status === 'interrupted', afterResume.import)
    check('control: no extra attempts', totalAttempts(afterResume) === 4, totalAttempts(afterResume))
  }

  if (arm === 'cluster') {
    check('cluster: six queued messages after kill', afterKill.cluster?.messages === 6, afterKill.cluster)
    check('cluster: three unanswered after kill', afterKill.cluster?.unanswered === 3, afterKill.cluster)
    check('cluster: six books after restart', afterResume.books.length === 6, afterResume.books.length)
    check('cluster: book b04 delivered twice', attemptFor(afterResume, 'b04') === 2, afterResume.attempts)
    check('cluster: seven attempts after restart', totalAttempts(afterResume) === 7, totalAttempts(afterResume))
    check('cluster: every message answered', afterResume.cluster?.unanswered === 0, afterResume.cluster)
    check('cluster: verify does not replay', totalAttempts(afterVerify) === 7, totalAttempts(afterVerify))
  }

  if (arm === 'cluster-ephemeral') {
    check('cluster-ephemeral: no stored messages after kill', afterKill.cluster?.messages === 0, afterKill.cluster)
    check('cluster-ephemeral: three books stay after restart', afterResume.books.length === 3, afterResume.books.length)
    check('cluster-ephemeral: no redelivery', totalAttempts(afterResume) === 4, totalAttempts(afterResume))
  }

  if (arm === 'workflow') {
    check('workflow: six books after restart', afterResume.books.length === 6, afterResume.books.length)
    check('workflow: book b04 attempted twice', attemptFor(afterResume, 'b04') === 2, afterResume.attempts)
    check('workflow: books b01-b03 attempted once', ['b01', 'b02', 'b03'].every((book) => attemptFor(afterResume, book) === 1), afterResume.attempts)
    check('workflow: seven attempts after restart', totalAttempts(afterResume) === 7, totalAttempts(afterResume))
    check('workflow: every book rated', afterResume.books.every((book) => book.rating === 4), afterResume.books)
    check('workflow: completed', resume.events.some((e) => e.event === 'complete' && e.ok === true), resume.events)
    check('workflow: verify does not replay', totalAttempts(afterVerify) === 7, totalAttempts(afterVerify))
  }

  for (const [phase, run] of [['start', start], ['resume', resume], ['verify', verify]]) {
    check(`${arm}: ${phase} produced no error`, !run.stderr.includes('"event":"error"'), run.stderr)
    check(`${arm}: ${phase} did not time out`, !run.timedOut, run.timedOut)
  }

  evidence.arms[arm] = {
    kill: start.killedAt,
    exit: { start: { code: start.code, signal: start.signal }, resume: { code: resume.code, signal: resume.signal }, verify: { code: verify.code, signal: verify.signal } },
    afterKill,
    afterResume,
    afterVerify,
    resumeEvents: resume.events
  }
}

evidence.checks = { passed: failures.length === 0, failures }
writeFileSync(path.join(results, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n')

process.stdout.write('\n=== summary ===\n')
for (const arm of arms) {
  const a = evidence.arms[arm]
  process.stdout.write(
    `${arm.padEnd(9)} after kill: ${a.afterKill.books.length} books, ${totalAttempts(a.afterKill)} attempts, ` +
    `${a.afterKill.import?.status ?? '-'} | after restart: ${a.afterResume.books.length} books, ` +
    `${totalAttempts(a.afterResume)} attempts, b04 x${attemptFor(a.afterResume, 'b04')} | verify: ${totalAttempts(a.afterVerify)} attempts\n`
  )
}
if (failures.length > 0) {
  process.stdout.write(`\nFAILED CHECKS\n${JSON.stringify(failures, null, 2)}\n`)
  process.exit(1)
}
process.stdout.write('\nall checks passed\n')
