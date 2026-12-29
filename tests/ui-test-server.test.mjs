import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { Agent, createServer, request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

import { createStaticServer, TEST_SERVER_HOST } from "./ui/static-server.mjs";

const LARGE_FILE_BYTES = 8 * 1024 * 1024;

let sandbox;
let server;
let port;

before(async () => {
  sandbox = await mkdtemp(join(tmpdir(), "ui-test-server-"));
  const root = join(sandbox, "site");
  await mkdir(join(root, "modeling"), { recursive: true });
  await mkdir(join(root, "assets", "empty"), { recursive: true });
  await mkdir(join(root, ".git"), { recursive: true });
  await mkdir(join(root, "assets", ".cache"), { recursive: true });
  await mkdir(join(root, "linked-index"), { recursive: true });
  await mkdir(join(sandbox, "elsewhere"), { recursive: true });
  await Promise.all([
    writeFile(join(sandbox, "outside.txt"), "outside the served root"),
    writeFile(join(root, "home.html"), "<!doctype html><title>home</title>"),
    writeFile(join(root, "modeling", "index.html"), "<!doctype html><title>modeling</title>"),
    writeFile(join(root, "assets", "two words.png"), "png bytes"),
    writeFile(join(root, "assets", "icon.SVG"), "<svg/>"),
    writeFile(join(root, "assets", "pointer.cur"), "cursor bytes"),
    writeFile(join(root, "assets", "clip.mp4"), Buffer.alloc(LARGE_FILE_BYTES, 7)),
    writeFile(join(root, ".env"), "SECRET=1"),
    writeFile(join(root, ".git", "config"), "[core]"),
    writeFile(join(root, "assets", ".cache", "entry.txt"), "cached"),
    writeFile(join(sandbox, "elsewhere", "page.html"), "another checkout"),
    symlink(join(root, "home.html"), join(root, "alias.html")),
    symlink(join(root, "home.html"), join(root, ".alias.html")),
    symlink(join(root, ".env"), join(root, "settings.txt")),
    symlink(join(sandbox, "outside.txt"), join(root, "borrowed.txt")),
    symlink(join(sandbox, "elsewhere"), join(root, "borrowed")),
    symlink(join(root, ".env"), join(root, "linked-index", "index.html")),
  ]);
  server = createStaticServer({ root });
  server.listen(0, TEST_SERVER_HOST);
  await once(server, "listening");
  ({ port } = server.address());
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await once(server, "close");
  await rm(sandbox, { recursive: true, force: true });
});

/**
 * Sends the path exactly as written; `fetch` would normalize `..` away first.
 *
 * @param {string} path
 * @param {{method?: string, headers?: Record<string, string>, agent?: Agent, port?: number}} [options]
 * @returns {Promise<{status: number, headers: import("node:http").IncomingHttpHeaders, body: Buffer, reusedSocket: boolean}>}
 */
const send = (path, { method = "GET", headers = {}, agent, port: targetPort = port } = {}) =>
  new Promise((resolveResponse, reject) => {
    const outgoing = httpRequest(
      { host: TEST_SERVER_HOST, port: targetPort, path, method, headers, agent },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolveResponse({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks),
            reusedSocket: outgoing.reusedSocket,
          }),
        );
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });

test("a file is served with its type, length and modification time", async () => {
  const response = await send("/home.html");

  assert.equal(response.status, 200);
  assert.equal(response.body.toString(), "<!doctype html><title>home</title>");
  assert.equal(response.headers["content-type"], "text/html");
  assert.equal(response.headers["content-length"], String(response.body.length));
  assert.ok(!Number.isNaN(Date.parse(response.headers["last-modified"])));
});

test("HEAD describes the file without sending it", async () => {
  const response = await send("/home.html", { method: "HEAD" });

  assert.equal(response.status, 200);
  assert.equal(response.headers["content-length"], "34");
  assert.equal(response.body.length, 0);
});

test("a cache token and percent-encoding do not change which file is served", async () => {
  assert.equal((await send("/home.html?v=game-build-abc123")).status, 200);

  const spaced = await send("/assets/two%20words.png");
  assert.equal(spaced.body.toString(), "png bytes");
  assert.equal(spaced.headers["content-type"], "image/png");
});

test("the type comes from the extension in any case, and an unknown one is opaque", async () => {
  assert.equal((await send("/assets/icon.SVG")).headers["content-type"], "image/svg+xml");
  assert.equal(
    (await send("/assets/pointer.cur")).headers["content-type"],
    "application/octet-stream",
  );
});

test("a directory serves its index and redirects a path without the slash", async () => {
  const index = await send("/modeling/");
  assert.equal(index.status, 200);
  assert.equal(index.body.toString(), "<!doctype html><title>modeling</title>");
  assert.equal(index.headers["content-type"], "text/html");

  const redirect = await send("/modeling?shoot=3");
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.location, "/modeling/?shoot=3");

  // URL parsing reduces this to the path `//modeling`.
  const doubled = await send("/.//modeling");
  assert.equal(doubled.status, 301);
  assert.equal(doubled.headers.location, "/modeling/", "never a protocol-relative address");
});

test("a missing file and a directory without an index are not found", async () => {
  for (const path of ["/missing.png", "/assets/empty/", "/home.html/"]) {
    const response = await send(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.body.length, 0, path);
  }
});

test("nothing outside the served root can be read", async () => {
  for (const path of ["/../outside.txt", "/..%2Foutside.txt", "/assets/..%2F..%2Foutside.txt"]) {
    assert.equal((await send(path)).status, 404, path);
  }
});

test("a dot-prefixed file or directory is never served", async () => {
  for (const path of ["/.env", "/.git/config", "/.git/", "/assets/.cache/entry.txt"]) {
    assert.equal((await send(path)).status, 404, path);
  }
});

test("a symbolic link is judged by its name and by where it leads", async () => {
  const alias = await send("/alias.html");
  assert.equal(alias.status, 200);
  assert.equal(alias.body.toString(), "<!doctype html><title>home</title>");

  for (const path of [
    "/.alias.html",
    "/settings.txt",
    "/borrowed.txt",
    "/borrowed/page.html",
    "/borrowed/",
    "/linked-index/",
  ]) {
    const response = await send(path);
    assert.equal(response.status, 404, path);
    assert.equal(response.body.length, 0, path);
  }
});

test("a path that is not valid percent-encoding is a bad request", async () => {
  assert.equal((await send("/%E0%A4%A")).status, 400);
});

test("only GET and HEAD are allowed", async () => {
  const response = await send("/home.html", { method: "POST" });

  assert.equal(response.status, 405);
  assert.equal(response.headers.allow, "GET, HEAD");
});

test("a request addressed to another host name is refused", async () => {
  const rebound = await send("/home.html", { headers: { Host: `attacker.example:${port}` } });
  assert.equal(rebound.status, 403);
  assert.equal(rebound.body.length, 0);

  const otherPort = await send("/home.html", { headers: { Host: `${TEST_SERVER_HOST}:1` } });
  assert.equal(otherPort.status, 403);

  const named = await send("/home.html", { headers: { Host: `localhost:${port}` } });
  assert.equal(named.status, 200);
});

test("a byte-range request gets the whole file", async () => {
  const response = await send("/assets/clip.mp4", { headers: { Range: "bytes=100-199" } });

  assert.equal(response.status, 200);
  assert.equal(response.body.length, LARGE_FILE_BYTES);
  assert.equal(response.headers["content-type"], "video/mp4");
  assert.equal(response.headers["accept-ranges"], undefined);
  assert.equal(response.headers["content-range"], undefined);
});

test("one connection carries consecutive requests", async () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const first = await send("/home.html", { agent });
    const second = await send("/modeling/", { agent });

    assert.equal(first.reusedSocket, false);
    assert.equal(second.reusedSocket, true);
    assert.equal(second.status, 200);
  } finally {
    agent.destroy();
  }
});

test("a download abandoned partway leaves the server serving", async () => {
  await new Promise((resolveAbort, reject) => {
    const outgoing = httpRequest(
      { host: TEST_SERVER_HOST, port, path: "/assets/clip.mp4" },
      (response) => {
        response.once("data", () => {
          outgoing.destroy();
          resolveAbort();
        });
        response.once("end", () =>
          reject(new Error(`status ${response.statusCode} ended before any byte arrived`)),
        );
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });

  const next = await send("/assets/clip.mp4");
  assert.equal(next.status, 200);
  assert.equal(next.body.length, LARGE_FILE_BYTES);
});

/** @returns {Promise<number>} a port nothing is listening on. */
const findFreePort = async () => {
  const probe = createServer();
  probe.listen(0, TEST_SERVER_HOST);
  await once(probe, "listening");
  const { port: freePort } = probe.address();
  probe.close();
  await once(probe, "close");
  return freePort;
};

/**
 * Resolves once the server answers; a refused connection means it is still
 * starting. Stops with an error if the process dies first.
 */
const waitForServer = async (targetPort, child) => {
  while (child.exitCode === null && child.signalCode === null) {
    const response = await send("/home.html", { port: targetPort }).catch(() => undefined);
    if (response) return response;
    await new Promise((resolveTick) => setImmediate(resolveTick));
  }
  throw new Error(`the server exited with status ${child.exitCode} before answering`);
};

test("run as a command, it serves this checkout on the configured port", async () => {
  const commandPort = await findFreePort();
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./ui/static-server.mjs", import.meta.url))],
    {
      // A working directory outside the checkout proves the root is not taken from it.
      cwd: sandbox,
      env: { ...process.env, UI_TEST_PORT: String(commandPort) },
      stdio: "ignore",
    },
  );
  try {
    const home = await waitForServer(commandPort, child);
    assert.equal(home.status, 200);
    assert.match(home.body.toString(), /<title>/);

    const script = await send("/tests/ui/static-server.mjs", { port: commandPort });
    assert.equal(script.status, 200);
    assert.equal(script.headers["content-type"], "text/javascript");
    assert.deepEqual(
      script.body,
      await readFile(new URL("./ui/static-server.mjs", import.meta.url)),
      "the file is this checkout's own",
    );
  } finally {
    child.kill();
    await once(child, "exit");
  }
});
