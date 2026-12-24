import assert from "node:assert/strict";
import { test } from "node:test";
import { easeOff, shoulder } from "../lib/engine.ts";

test("a single note is never turned down, a full keyboard is", () => {
  assert.equal(easeOff(0), 0);
  assert.equal(easeOff(0.1 / 6), 0);
  let last = 0;
  for (let x = 0; x <= 1; x += 0.01) {
    const now = easeOff(x);
    assert.ok(now <= last && now > -1, `at ${x}`);
    last = now;
  }
});

test("peaks are rounded, never cut flat or past full level", () => {
  assert.equal(shoulder(0.5), 0.5);
  for (let x = 0; x < 1.6; x += 0.01) assert.ok(shoulder(x + 0.01) - shoulder(x) > 1e-5, `still rising at ${x}`);
  assert.ok(shoulder(6) < 1 && shoulder(-6) > -1);
});
