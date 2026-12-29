#!/usr/bin/env node
/**
 * The static file server the browser suites run against.
 *
 * It keeps connections alive, so a page that asks for some 170 files does not
 * open a connection for each one, and it holds up when every Playwright worker
 * loads at once. It serves what is on disk at the time of each request.
 *
 * Deliberate limits, which specs rely on:
 * - No byte ranges: a `Range` header gets the whole file.
 * - No directory listings: a directory without `index.html` is a 404.
 * - Only `GET` and `HEAD`.
 *
 * Two guards keep the checkout private while the server is up. A request must
 * name this server in its `Host` header, so a page on another site cannot read
 * the checkout by pointing its own hostname at the loopback address. A path
 * with a dot-prefixed segment (`.git`, `.env`, `.dev.vars`) is never served.
 */

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { resolveUiTestPort } from "./server-config.mjs";

/** The loopback address the suites reach the server on. */
export const TEST_SERVER_HOST = "127.0.0.1";

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

/** One fixed table, so every platform serves a file with the same type. */
const CONTENT_TYPES = Object.freeze({
  ".css": "text/css",
  ".gif": "image/gif",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".mjs": "text/javascript",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
});

const INDEX_FILE = "index.html";

/**
 * @param {import("node:http").ServerResponse} response
 * @param {number} status
 * @param {Record<string, string>} [headers]
 */
const sendEmpty = (response, status, headers = {}) => {
  response.writeHead(status, { ...headers, "Content-Length": 0 }).end();
};

/**
 * Maps a request path onto a file under `root`.
 *
 * @param {string} root absolute directory being served.
 * @param {string} pathname percent-encoded path from the request line.
 * @returns {string | undefined} the absolute path, or `undefined` when the
 *   path leaves `root` or passes through a dot-prefixed segment.
 * @throws {URIError} when the path is not valid percent-encoding.
 */
const resolveServedPath = (root, pathname) => {
  const path = resolve(root, `.${decodeURIComponent(pathname)}`);
  if (path !== root && !path.startsWith(root + sep)) return undefined;
  const hidden = path
    .slice(root.length)
    .split(sep)
    .some((segment) => segment.startsWith("."));
  return hidden ? undefined : path;
};

/** @returns {Promise<import("node:fs").Stats | undefined>} `undefined` when nothing is there. */
const statOrUndefined = (path) => stat(path).catch(() => undefined);

/**
 * Answers one request.
 *
 * @param {string} root absolute directory being served.
 * @param {import("node:http").IncomingMessage} request
 * @param {import("node:http").ServerResponse} response
 */
const serve = async (root, request, response) => {
  const { localPort } = request.socket;
  const host = request.headers.host;
  if (host !== `${TEST_SERVER_HOST}:${localPort}` && host !== `localhost:${localPort}`) {
    sendEmpty(response, 403);
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendEmpty(response, 405, { Allow: "GET, HEAD" });
    return;
  }

  let pathname;
  let search;
  let path;
  try {
    ({ pathname, search } = new URL(request.url, "http://test-server.invalid"));
    path = resolveServedPath(root, pathname);
  } catch {
    sendEmpty(response, 400);
    return;
  }
  let stats = path && (await statOrUndefined(path));
  if (stats?.isDirectory()) {
    if (!pathname.endsWith("/")) {
      // Relative references on the page resolve against the directory. One
      // leading slash, so the target can never be read as another host.
      sendEmpty(response, 301, { Location: `/${pathname.replace(/^\/+/, "")}/${search}` });
      return;
    }
    path = join(path, INDEX_FILE);
    stats = await statOrUndefined(path);
  } else if (pathname.endsWith("/")) {
    // A file has no directory form.
    stats = undefined;
  }
  if (!stats?.isFile()) {
    sendEmpty(response, 404);
    return;
  }

  response.writeHead(200, {
    "Content-Length": stats.size,
    "Content-Type": CONTENT_TYPES[extname(path).toLowerCase()] ?? DEFAULT_CONTENT_TYPE,
    "Last-Modified": stats.mtime.toUTCString(),
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  // A browser that navigates away mid-download closes the stream early.
  await pipeline(createReadStream(path), response).catch(() => response.destroy());
};

/**
 * @param {{root: string}} options `root` is the directory to serve.
 * @returns {import("node:http").Server} a server that is not yet listening.
 */
export const createStaticServer = ({ root }) => {
  const servedRoot = resolve(root);
  return createServer((request, response) => serve(servedRoot, request, response));
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createStaticServer({ root: fileURLToPath(new URL("../../", import.meta.url)) }).listen(
    resolveUiTestPort(),
    TEST_SERVER_HOST,
  );
}
