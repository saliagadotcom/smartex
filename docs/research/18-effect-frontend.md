# Reconnect needs a server-owned turn

The current server saves a reply after streaming. Reloading midway loses the handle to that work. A [separate fixture](../../spikes/11-effect-frontend/results.md) let a browser reattach by turn ID and cursor, or explicitly stop one answer and keep its partial text. It kept active work in memory. Restart recovery remains open.

| Production build | Initial JS, gzip | Median first visible text |
| --- | ---: | ---: |
| Current composer | 68.4 KiB | 258 ms |
| Typed HttpApi, SSE and new view | 132.7 KiB | 259 ms |
| Same view with Atom | 138.7 KiB | 257 ms |

These are ten warm loopback runs per variant with a scripted 250 ms delay. The first comparison also changes the view and protocol. Only the last comparison isolates Atom. Cold load and mobile performance remain unknown.

Start with a typed server contract and ordered replay. Test Atom where multiple views share state. Keep component-local state for isolated controls. Test repeated disconnects and navigation before choosing the subscription lifetime.

Run `bash spikes/replay-p1.sh 11` with Docker and `08bef9b` in Git history. The script prints the temporary checkout path. Find builds, timing results and browser captures under `.test-results/p1/` there.
