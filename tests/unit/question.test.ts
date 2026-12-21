import { expect, test } from "vitest";
import { question } from "../../packages/domain/src/index.ts";

test("trim before validating the message length", () => {
  expect(question("  Hello  ")).toBe("Hello");
  expect(question("x".repeat(2000))).toHaveLength(2000);
  for (const value of ["  ", "x".repeat(2001), 42]) expect(() => question(value)).toThrow();
});
