# First-message acceptance spike

**Outcome: a unique `(owner_id, submission_key)` row plus `INSERT ... ON CONFLICT DO NOTHING RETURNING` made two independent PostgreSQL connections agree on one conversation, one message, one accepted turn and the same receipt. The measured recommendation is to keep tagged SQL with Schema decoding and the installed `Migrator`, and not to add a query builder for this surface.**

The spike runs against a disposable PostgreSQL 18.6 container with synthetic owners and text. It uses Effect 4.2.1 and `@effect/sql-pg` 4.2.1 from the clone's installed set. It does not read `.env`, the shared `smartex-dev` database, or any model provider. Source is in [`spikes/12-first-message-acceptance`](spikes/12-first-message-acceptance); the latest machine-readable evidence is [`results/evidence.json`](spikes/12-first-message-acceptance/results/evidence.json).

## What was run

```sh
cd spikes/12-first-message-acceptance
npm ci
npm run check
npm run spike
```

The spike executed **44 checks, 0 failed**. `just verify` also passed in the clone: formatting, lint, typecheck, Effect diagnostics and dependency rules, 3 unit tests, 1 integration test and 2 end-to-end tests.

The clone is at `fc8075f`; `just setup` completed before the spike. Node is `v26.10.0` on `darwin/arm64`.

## Measured results

| Scenario | Result |
| --- | --- |
| Two connections race the same owner and submission key | two distinct backend PIDs; both observed a two-holder barrier; one `accepted`, one `duplicate`; identical receipt; 1 conversation, 1 message, 1 accepted turn |
| Same key, changed text | `SubmissionConflict`; counts stayed 1/1/1; stored receipt unchanged |
| New key, identical text | accepted; counts became 2/2/2 |
| Another owner, same key and text | accepted in that owner's scope; that owner 1/1/1; the first owner stayed 2/2/2 |
| Failure after conversation and message inserts | transaction rolled back to 0/0/0; retry created 1/1/1 |
| Migrations run twice | first run applied six migrations; second applied zero; migration table had six rows |
| Rename at version 1 | version became 2; a stale version-1 rename returned `VersionConflict`; two concurrent version-1 renames produced one winner and one conflict |
| Keyset page over 1,200 rows with tied timestamps | 1,200 visited, 1,200 unique, strictly descending by id; plan used `Index Only Scan using conversation_page_idx` |
| Insert at the top between pages | offset page two repeated row `1160`; keyset page two started at `1159` and repeated nothing |
| Naive table without the unique constraint | the same race wrote two rows |

The identical receipt was the stored canonical JSON for both racers, including `conversationId`, `messageId`, `turnId` and `acceptedAt`. The winning transaction stored it on the conversation before commit, so the blocked loser read the same value after its conflict wait.

## Negative controls

| Control | Observation |
| --- | --- |
| Remove the unique constraint (`naive_conversation`) | two rows for one owner and key |
| Offset page two after a top insert | one duplicate (`1160`) |
| Keyset page two after the same insert | no duplicate |
| Detached client writes `audit` while the acceptance transaction later fails | conversation rolled back, audit row survived; this is why a repository must use the ambient `SqlClient` instead of owning a client |
| Raw duplicate insert without `ON CONFLICT` | `SqlError` with reason `UniqueViolation`, constraint `conversation_owner_submission_key`, `isRetryable: false` |
| Decode an `int8` id as `Schema.Number` | `SchemaError`, `Expected number at ["id"]` |
| Malformed stored receipt | custom `ReceiptDecodeError`; 1 conversation, 0 messages, 0 turns |
| Connect to closed port 1 | `SqlError` with reason `ConnectionError`, `isRetryable: true` |

## Migrations and the installed Migrator API

The spike uses the installed API directly:

```ts
Migrator.make({})({
  table: "first_message_migrations",
  loader: Migrator.fromRecord({ "1_conversation": migration, ... }),
});
```

`Migrator.make` returns an effect whose success is the list of applied `[id, name]` pairs, whose failure is `MigrationError | SqlError`, and which requires `SqlClient` ([`Migrator.ts:116`](apps/server/node_modules/effect/src/sql/Migrator.ts#L116)). The default table is `effect_sql_migrations`; the spike overrides it ([`Migrator.ts:129`](apps/server/node_modules/effect/src/sql/Migrator.ts#L129)). On PostgreSQL the run takes `LOCK TABLE ... IN ACCESS EXCLUSIVE MODE` ([`Migrator.ts:270`](apps/server/node_modules/effect/src/sql/Migrator.ts#L270)), records pending ids before running them, and wraps the run in `sql.withTransaction` ([`Migrator.ts:346`](apps/server/node_modules/effect/src/sql/Migrator.ts#L346)). A concurrent run that loses the lock is caught as `MigrationError` kind `Locked` and returns an empty list ([`Migrator.ts:302`](apps/server/node_modules/effect/src/sql/Migrator.ts#L302)). `fromRecord` parses `<id>_<name>` keys and sorts by numeric id ([`Migrator.ts:438`](apps/server/node_modules/effect/src/sql/Migrator.ts#L438)).

**Measured:** sequential second run is a no-op. **Not measured:** two simultaneous `migrate` calls; the `Locked` path above is a source fact.

The application already uses the same constructor in [`packages/database/src/index.ts:15`](packages/database/src/index.ts#L15). The spike adds an explicit table name and six migrations.

## Pagination

The page index is `(owner_id, updated_at DESC, id DESC)` ([`db.ts:82`](spikes/12-first-message-acceptance/src/db.ts#L82)). The keyset read compares the row pair, `(updated_at, id) < (cursor.updated_at, cursor.id)`, and orders by the same pair ([`pagination.ts:77`](spikes/12-first-message-acceptance/src/pagination.ts#L77)). With all 1,200 timestamps tied, the id tiebreaker is what makes the order total. The measured plan was an index-only scan, not a sort.

Offset paging is not stable under a top insert: page one is read, a new row with a higher id and the same timestamp is inserted, and offset page two repeats the previous page's last row. The keyset page two continues below the cursor and does not repeat it. This matches the research brief's proposed `(updated_at DESC, id DESC)` index and keyset page ([`04-conversation-lifecycle.md:185`](docs/research/04-conversation-lifecycle.md#L185)).

**Limitation:** the plan was measured on 1,200 rows on this machine. A different row count or statistics could choose a different plan; the index is still the one the query needs.

## Tagged SQL plus Schema versus a query builder

**Measured code shape:** the repository has 15 tagged statements in [`store.ts`](spikes/12-first-message-acceptance/src/store.ts) and 10 in [`pagination.ts`](spikes/12-first-message-acceptance/src/pagination.ts). The hand-written builder in [`builder.ts`](spikes/12-first-message-acceptance/src/builder.ts) is 38 lines for one page query. It produces the same first-page SQL text as the tagged query, but it still needs a raw `(updated_at, id) < (...)` fragment for the cursor and provides no row decoding. The acceptance insert needs `ON CONFLICT ... DO NOTHING RETURNING`; a real builder would need conflict and returning support, and Schema would still be needed for the JSONB receipt and `int8` ids.

No third-party builder was installed, so this is a code-shape and capability comparison, not a benchmark. The measured boundary failure is concrete: the driver decodes `int8` as `bigint`, and `Schema.Number` rejects it with `SchemaError`. A builder's row type would not have caught that unless it also carried a runtime decoder.

**Proposal:** keep tagged SQL plus Schema. Revisit if SmartEx adds a second SQL dialect, needs many dynamically composed filters, or a builder can express conflict, returning and row comparison without escape hatches. The unique key, the transaction boundary and the receipt rule are the parts that carry the recovery guarantee; the query syntax does not.

## Transaction ownership and typed failures

`Acceptance.accept` owns `sql.withTransaction` ([`acceptance.ts:59`](spikes/12-first-message-acceptance/src/acceptance.ts#L59)). `ConversationStore` methods yield the ambient `SqlClient` and never open their own transaction ([`store.ts:66`](spikes/12-first-message-acceptance/src/store.ts#L66)). The rollback test proves all three store writes belong to that boundary. The detached-client control proves the opposite failure mode: a store that owns a separate client commits outside the boundary, so its audit row survives the rollback. Effect gives each client its own transaction service ([`SqlClient.ts:373`](node_modules/effect/src/sql/SqlClient.ts#L373)), and `withTransaction` documents that nested work uses the client's transaction ([`SqlClient.ts:135`](node_modules/effect/src/sql/SqlClient.ts#L135)).

Typed failures observed at the boundary:

| Failure | Type and fields |
| --- | --- |
| Duplicate key without `ON CONFLICT` | `SqlError`, reason `UniqueViolation`, constraint name, not retryable |
| Refused connection | `SqlError`, reason `ConnectionError`, retryable |
| Wrong row shape | `SchemaError`, expected number at `id` |
| Malformed receipt | custom `ReceiptDecodeError` |
| Changed payload | custom `SubmissionConflict` with accepted and received hashes |
| Stale rename | custom `VersionConflict` with expected and actual versions |

The driver's reasons are defined in [`SqlError.ts:33`](node_modules/effect/src/sql/SqlError.ts#L33) and [`SqlError.ts:159`](node_modules/effect/src/sql/SqlError.ts#L159). The schema types are in [`schema.ts`](spikes/12-first-message-acceptance/src/schema.ts).

## Measured versus proposed

**Measured in this spike:** the race outcome and receipt identity; changed-payload conflict; new-key identical text; cross-owner isolation; rollback after an intermediate insert; two migration runs; optimistic rename with stale and concurrent conflicts; 1,200-row keyset pagination with tied timestamps and its index plan; offset duplication versus keyset stability; naive-table negative control; the typed failures above; the detached-client transaction leak.

**Proposed, not measured:** using this acceptance shape behind the HTTP `POST` from the composer brief; storing the receipt as the response body; treating an unconfirmed send as possibly delivered on the client; adding the unique key to the real schema; replacing offset paging with the keyset page in the product. The spike does not implement the client, HTTP layer, draft revisions or model turns.

## Source references

- [`docs/strategy/03-v1-scope.md:21`](docs/strategy/03-v1-scope.md#L21): the lost-confirmation test requires one conversation, one accepted message and the newer draft intact; line 28 requires identical text with a deliberate new send to be accepted.
- [`docs/research/05-composer-recovery.md:196`](docs/research/05-composer-recovery.md#L196): reserve a stable draft ID scoped to its owner, atomically create the conversation and first message, and return the original conversation on retry. Line 215 asks for the simultaneous-attempt test.
- [`docs/research/04-conversation-lifecycle.md:185`](docs/research/04-conversation-lifecycle.md#L185): add the keyset index on `(updated_at DESC, id DESC)` and replace the unbounded list with a keyset page.
- [`spikes/12-first-message-acceptance/src/acceptance.ts:48`](spikes/12-first-message-acceptance/src/acceptance.ts#L48): acceptance transaction and conflict path.
- [`spikes/12-first-message-acceptance/src/store.ts:66`](spikes/12-first-message-acceptance/src/store.ts#L66): `ON CONFLICT DO NOTHING RETURNING` and the other repository statements.
- [`spikes/12-first-message-acceptance/src/pagination.ts:77`](spikes/12-first-message-acceptance/src/pagination.ts#L77): keyset page.
- [`spikes/12-first-message-acceptance/src/main.ts:133`](spikes/12-first-message-acceptance/src/main.ts#L133): race assertions; later sections cover rollback, rename, pagination, typed failures and the detached-client control.

## Limitations

- This is a database spike, not an HTTP or browser test. It proves the acceptance transaction, not the composer's draft revision or the client's unconfirmed state.
- The spike dedupes the first submission with a stable `submission_key`. It does not implement the separate client message id for later sends, attachments or draft revisions.
- Payload identity is a SHA-256 of the text only. Attachments and other request fields are outside this experiment.
- The two-racer barrier uses a shared advisory lock and a 100 ms hold. It makes overlap observable, but correctness rests on the unique constraint, which the naive control demonstrates. The measured run is one sample; the checks were repeated three times without failure.
- The rollback failure is injected after the message insert. It proves PostgreSQL transaction rollback, not a process crash during commit.
- Migration concurrency is read from the installed source, not executed.
- The index plan is specific to 1,200 tied rows and this PostgreSQL version.
- The builder comparison is code shape only; no third-party builder was installed or benchmarked.
- The spike uses the disposable container's `smartex` database and synthetic rows only. No `.env`, shared database or live model call was used.
