const started = Date.now()

// The driver reads these lines to decide when to SIGKILL a child process.
export function event(name: string, fields: Record<string, unknown> = {}): void {
  process.stdout.write(JSON.stringify({ event: name, ms: Date.now() - started, ...fields }) + '\n')
}
