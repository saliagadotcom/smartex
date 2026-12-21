import { Effect, ManagedRuntime } from 'effect'
import { SqliteClient } from '@effect/sql-sqlite-node'
import * as Control from './control.js'
import * as Cluster from './cluster.js'
import * as Workflow from './workflow.js'

const [arm, phase, filename] = process.argv.slice(2)
const phases = ['start', 'resume', 'verify']

if (!arm || !phase || !filename || !['control', 'cluster', 'cluster-ephemeral', 'workflow'].includes(arm) || !phases.includes(phase)) {
  console.error('usage: tsx src/main.ts <control|cluster|cluster-ephemeral|workflow> <start|resume|verify> <sqlite-file>')
  process.exit(2)
}

const sqlLive = SqliteClient.layer({ filename, busyTimeout: '1 second' })

const run = async (): Promise<void> => {
  if (arm === 'control') {
    const effect = phase === 'start' ? Control.start : phase === 'resume' ? Control.resume : Control.verify
    await Effect.runPromise(effect.pipe(Effect.provide(sqlLive)))
    return
  }
  if (arm === 'cluster' || arm === 'cluster-ephemeral') {
    const runtime = ManagedRuntime.make(
      arm === 'cluster' ? Cluster.makeLayer(filename) : Cluster.makeEphemeralLayer(filename)
    )
    try {
      if (arm === 'cluster-ephemeral' && phase === 'start') await runtime.runPromise(Cluster.startEphemeral)
      else if (phase === 'start') await runtime.runPromise(Cluster.start)
      else if (phase === 'resume') await runtime.runPromise(Cluster.resume)
      else await runtime.runPromise(Cluster.verify)
    } finally {
      await runtime.dispose()
    }
    return
  }
  const runtime = ManagedRuntime.make(Workflow.makeLayer(filename))
  try {
    if (phase === 'start') await runtime.runPromise(Workflow.start)
    else if (phase === 'resume') await runtime.runPromise(Workflow.resume)
    else await runtime.runPromise(Workflow.verify)
  } finally {
    await runtime.dispose()
  }
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(JSON.stringify({ event: 'error', arm, phase, message }) + '\n')
  process.exit(1)
})
