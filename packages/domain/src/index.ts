import { Schema } from "effect";

export const question = Schema.decodeUnknownSync(
  Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
);
export type Turn = { question: string; answer: string };
