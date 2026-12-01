// node keys.test.mjs
import assert from "node:assert/strict";
import { route } from "./keys.js";

const ev = (code, key, mods = {}) => ({ code, key, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });

assert.deepEqual(route(ev("KeyA", "a")), { key: 29, meta: 0 });
assert.deepEqual(route(ev("KeyA", "A", { shiftKey: true })), { key: 29, meta: 1 | 64 });
assert.deepEqual(route(ev("Digit1", "1")), { text: "1" });
assert.deepEqual(route(ev("Digit8", "*", { shiftKey: true })), { text: "*" });
assert.deepEqual(route(ev("Enter", "Enter")), { key: 66, meta: 0 });
assert.deepEqual(route(ev("Escape", "Escape")), { key: 111, meta: 0 });
assert.deepEqual(route(ev("Backspace", "Backspace")), { key: 67, meta: 0 });
assert.deepEqual(route(ev("KeyH", "˙", { altKey: true })), { tap: 3 });
assert.equal(route(ev("KeyW", "w", { metaKey: true })), null);
assert.equal(route(ev("KeyQ", "œ", { altKey: true })), null);
assert.deepEqual(route(ev("F1", "F1")), { key: 1, meta: 0 });
console.log("keys ok");
