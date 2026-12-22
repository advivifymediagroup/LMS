import { test } from "node:test";
import assert from "node:assert/strict";
import { splitDrafts } from "./draft.ts";

test("splitDrafts separates drafts from the answer around them", () => {
  assert.deepEqual(splitDrafts("Here you go:\n\n```draft\nSubject: Hi\n\nHello\n```\n\nCheck the date."), [
    { draft: false, text: "Here you go:" },
    { draft: true, text: "Subject: Hi\n\nHello" },
    { draft: false, text: "Check the date." },
  ]);
});

test("splitDrafts: no draft, and one still being written", () => {
  assert.deepEqual(splitDrafts("Just text"), [{ draft: false, text: "Just text" }]);
  assert.deepEqual(splitDrafts("```draft\nHello th"), [{ draft: true, text: "Hello th" }]);
});
