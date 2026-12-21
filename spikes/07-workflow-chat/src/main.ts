import { Effect } from 'effect'
import { runCase } from './cases.js'
import { makeControl, makeLayer } from './model.js'
import { makeLayer as makeWorkflowLayer } from './workflow.js'

const [caseName, phase, filename, releasePath] = process.argv.slice(2)
const cases = ['A', 'B', 'C', 'D', 'E']
const phases = ['run', 'followup', 'start', 'reopen', 'verify']

if (
  !caseName ||
  !phase ||
  !filename ||
  !cases.includes(caseName) ||
  !phases.includes(phase)
) {
  console.error(
    'usage: tsx src/main.ts <A|B|C|D|E> <run|followup|start|reopen|verify> <sqlite-file> [release-file]'
  )
  process.exit(2)
}

const control = makeControl(releasePath ?? '')
const model = makeLayer(control)
const layer = makeWorkflowLayer(filename, model)

Effect.runPromise(
  runCase(caseName as 'A' | 'B' | 'C' | 'D' | 'E', phase as 'run' | 'followup' | 'start' | 'reopen' | 'verify', releasePath ?? '', control).pipe(
    Effect.provide(layer)
  )
).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(
    JSON.stringify({ event: 'error', case: caseName, phase, message }) + '\n'
  )
  process.exitCode = 1
})
