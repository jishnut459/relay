import test from "node:test";
import assert from "node:assert/strict";
import { parsePasted, rowProblems } from "./invite-rows.ts";

test("pasted spreadsheet and comma lines become rows", () => {
  assert.deepEqual(
    parsePasted(
      "Priya Nair\tpriya@example.test\r\n\nArjun, arjun@example.test\nsara@example.test\n",
    ),
    [
      { name: "Priya Nair", email: "priya@example.test" },
      { name: "Arjun", email: "arjun@example.test" },
      { name: "", email: "sara@example.test" },
    ],
  );
});
test("bad, repeated and existing emails are flagged", () => {
  assert.deepEqual(
    rowProblems(
      [
        { name: "", email: "a@example.test" },
        { name: "", email: "A@Example.test " },
        { name: "", email: "nope" },
        { name: "", email: "Here@example.test" },
        { name: "", email: "" },
      ],
      ["here@example.test"],
    ),
    [
      "",
      "Listed twice",
      "Enter a valid email",
      "Already a member or invited",
      "",
    ],
  );
});
