const started = Date.now()

// The driver reads these lines to release a blocked stream, stop a workflow or
// kill a child process. Every line is a JSON object with a millisecond offset
// and the phase label, so calls can be counted across processes.
export function event(name: string, fields: Record<string, unknown> = {}): void {
  process.stdout.write(
    JSON.stringify({
      event: name,
      process: process.env.SPIKE_PROCESS ?? 'unknown',
      case: process.env.SPIKE_CASE ?? 'unknown',
      ms: Date.now() - started,
      ...fields
    }) + '\n'
  )
}
