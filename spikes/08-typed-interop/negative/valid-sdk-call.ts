import type { ConversationId, SubmissionId } from "@earendil-works/pi-durable";
import type { AgentHandle } from "../src/adapter.js";

/**
 * Positive control: the same calls with the types the SDK derives. This file
 * must compile cleanly, so the negative control fails on the argument types,
 * not on a broken import or a missing member.
 */

declare const handle: AgentHandle;
declare const conn: ReturnType<AgentHandle["connect"]>;
declare const conversationId: ConversationId;
declare const submissionId: SubmissionId;

handle.submission.wait(submissionId);
handle.conversation.entries(conversationId, { order: "ascending" }, 100);
conn.on("pi.view", (frame) => void frame);
handle.conversation.submit(conversationId, { type: "input", content: "hello", whenBusy: "reject" });
