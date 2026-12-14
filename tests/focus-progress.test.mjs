import test from "node:test";
import assert from "node:assert/strict";
import { focusProgress } from "../components/focus-progress.js";

test("goal is optional and resets with the local day", () => {
  const stats = {dateKey: "Monday", focusMinutesToday: 35};
  assert.equal(focusProgress(stats, "Monday", 0), "");
  assert.equal(focusProgress(stats, "Monday", 30), "35 / 30 min · Goal met");
  assert.equal(focusProgress(stats, "Tuesday", 30), "0 / 30 min");
});
