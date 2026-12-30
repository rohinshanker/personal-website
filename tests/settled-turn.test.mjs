import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import { settledTurn } from "./helpers/settled-turn.mjs";

const bytes = new TextEncoder().encode("settled turn");

test("a turn with no crypto work outstanding is one event-loop turn", async () => {
  const order = [];
  setImmediate(() => order.push("queued before"));
  const turn = settledTurn().then(() => order.push("turn"));
  setImmediate(() => order.push("queued after"));
  await turn;
  await new Promise(setImmediate);
  assert.deepEqual(order, ["queued before", "turn", "queued after"]);
});

test("a turn ends only after a hash has been answered and acted on", async () => {
  let hashed = null;
  const pending = crypto.subtle.digest("SHA-256", bytes).then((digest) => {
    hashed = digest.byteLength;
  });
  await settledTurn();
  assert.equal(hashed, 32);
  await pending;
});

test("a turn waits out work that follows from an answer", async () => {
  let signed = null;
  const pending = crypto.subtle
    .importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    .then((key) => crypto.subtle.sign("HMAC", key, bytes))
    .then((signature) => {
      signed = signature.byteLength;
    });
  await settledTurn();
  assert.equal(signed, 32);
  await pending;
});

test("a refused call is counted out like an answered one", async () => {
  let refusal = null;
  const pending = crypto.subtle.digest("SHA-0", bytes).catch((error) => {
    refusal = error.name;
  });
  await settledTurn();
  assert.equal(refusal, "NotSupportedError");
  await pending;
  // Nothing is left outstanding, so the next turn is a single one again.
  let later = false;
  setImmediate(() => {
    later = true;
  });
  await settledTurn();
  await new Promise(setImmediate);
  assert.equal(later, true);
});

test("the wrapped methods still answer as before", async () => {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  assert.equal(
    Buffer.from(digest).toString("hex"),
    createHash("sha256").update(bytes).digest("hex"),
  );
});
