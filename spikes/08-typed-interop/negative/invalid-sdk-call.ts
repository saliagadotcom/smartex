import type { ConversationId, SubmissionId } from "@earendil-works/pi-durable";
import type { AgentHandle } from "../src/adapter.js";

/**
 * Compile-time negative control. Every line marked `expect TSxxxx` must fail to
 * type-check for that reason; `scripts/negative.mjs` runs tsc and asserts it.
 * These are the calls S04 made through `handle: any`.
 */

declare const handle: AgentHandle;
declare const conn: ReturnType<AgentHandle["connect"]>;
declare const conversationId: ConversationId;

handle.submission.wait("12"); // expect TS2345
handle.conversation.entries(1, { order: "ascending" }, 100); // expect TS2345
conn.on("pi.view", (frame: string) => void frame); // expect TS2769
handle.conversation.submit(conversationId, { type: "input", content: "hello", whenBusy: "queue" }); // expect TS2322
