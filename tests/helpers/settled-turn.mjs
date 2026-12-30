/**
 * An event-loop turn for tests that also waits out `crypto.subtle` work.
 *
 * The thread pool answers a hash or a signature in real time. A test that
 * counts turns while one is outstanding is therefore timing the machine: a slow
 * runner spends the turns before the answer arrives, and the test goes on as if
 * the page had already acted. `settledTurn` ends only on a turn with no such
 * answer outstanding, so a count of turns means the same on every machine.
 *
 * Importing this module wraps the `SubtleCrypto` methods for the whole process.
 */

let outstanding = 0;

const prototype = Object.getPrototypeOf(globalThis.crypto.subtle);
for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(prototype))) {
  if (name === "constructor" || typeof value !== "function") continue;
  prototype[name] = function tracked(...args) {
    const answer = value.apply(this, args);
    outstanding += 1;
    return answer.finally(() => {
      outstanding -= 1;
    });
  };
}

/** Resolves after one turn, and after any further turns `crypto.subtle` work needs. */
export const settledTurn = async () => {
  do {
    await new Promise(setImmediate);
  } while (outstanding > 0);
};
