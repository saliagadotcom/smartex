# A run ID can explain an interrupted reply

Give each generation attempt a server run ID. Log stage, duration, chunk count and outcome against it. Keep the submission key separate: delivery retries can refer to the same accepted message.

The [11 scripted checks](../../spikes/10-observability/results.md) distinguished a lost subscriber, explicit Stop, provider failure and database failure. A synthetic marker appeared in a positive control but stayed out of the projected logs and spans. Raw spans can still hold content. Defer exporting them.

The spike uses an internal Stop hook. It does not establish remote cancellation, live provider privacy or timeout behavior. A clean stream ending early can still look like success.

Run `bash spikes/replay-p1.sh 10` from a clone with `08bef9b` in its history. The script prints the temporary checkout path and leaves results there. It uses Docker and scripted replies. The application stays unchanged.
