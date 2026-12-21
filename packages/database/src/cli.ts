import { Effect } from "effect";
import { database, migrate, save } from "./index.ts";

await Effect.runPromise(
  Effect.gen(function* () {
    yield* migrate;
    if (process.argv[2] === "seed")
      yield* save({
        question: "Is the simulator connected?",
        answer: "Yes. This is a local example.",
      });
  }).pipe(Effect.provide(database(Number(process.env.DB_PORT)))),
);
