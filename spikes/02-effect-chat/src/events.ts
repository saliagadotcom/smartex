const started = Date.now()

// The driver reads these lines to release a blocked stream, detach a reader or
// kill a child process. Every line is a JSON object with a monotonically
// increasing millisecond offset.
export function event(name: string, fields: Record<string, unknown> = {}): void {
  process.stdout.write(JSON.stringify({ event: name, ms: Date.now() - started, ...fields }) + '\n')
}
