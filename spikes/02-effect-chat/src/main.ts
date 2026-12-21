import { Effect, Layer } from 'effect'
import { Chat } from 'effect/ai'
import { Persistence } from 'effect/persistence'
import { SqliteClient } from '@effect/sql-sqlite-node'
import { runCase, runRestartPhase } from './app/cases.js'
import { layer as AppArmLayer } from './app/appArm.js'
import { layer as ChatArmLayer } from './app/chatArm.js'
import { Store } from './app/store.js'
import { makeControl, makeLayer } from './model.js'

const [armName, caseName, phase, filename, releasePath] = process.argv.slice(2)
const arms = ['chat', 'app']
const cases = ['A', 'B', 'C', 'D', 'E']
const phases = ['run', 'start', 'reopen', 'verify']

if (
  !armName ||
  !caseName ||
  !phase ||
  !filename ||
  !arms.includes(armName) ||
  !cases.includes(caseName) ||
  !phases.includes(phase)
) {
  console.error('usage: tsx src/main.ts <chat|app> <A|B|C|D|E> <run|start|reopen|verify> <sqlite-file> [release-file]')
  process.exit(2)
}

const control = makeControl(releasePath ?? '')
const model = makeLayer(control)
const sqlLive = SqliteClient.layer({ filename, busyTimeout: '1 second' })

const arm =
  armName === 'chat'
    ? ChatArmLayer.pipe(
        Layer.provide(
          Chat.layerPersisted({ storeId: 'bookclub' }).pipe(Layer.provide(Persistence.layerBackingSql))
        ),
        Layer.provide(model)
      )
    : AppArmLayer.pipe(Layer.provide(Store.layer), Layer.provide(model))

const layer = Layer.merge(arm, model).pipe(Layer.provide(sqlLive))

const program =
  caseName === 'D'
    ? runRestartPhase(phase as 'start' | 'reopen' | 'verify', releasePath ?? '')
    : runCase(caseName as 'A' | 'B' | 'C' | 'E', releasePath ?? '')

Effect.runPromise(program.pipe(Effect.provide(layer))).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(JSON.stringify({ event: 'error', arm: armName, case: caseName, phase, message }) + '\n')
  process.exitCode = 1
})
