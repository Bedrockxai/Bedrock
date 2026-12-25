import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { CONNECT_PAGE, end } from './account.ts';
import { answer, seen } from './api.ts';
import { drawn } from './drawn.ts';

/** Test pages and a stand-in for the Bedrock server. Only for tests, only on this machine. */
export const PORT = 4599;
export const ORIGIN = `http://127.0.0.1:${PORT}`;

const pages: Record<string, string> = {
  '/extension/connect': CONNECT_PAGE,
  '/plain': '<!doctype html><html lang="en"><title>Plain page</title><h1>Plain page</h1><p>Nothing to type in here.</p></html>',
};
/** What careful sites allow, for example `?strict`. */
const CAREFUL: Record<string, Record<string, string>> = {
  /** Nothing of others. */
  strict: { 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src-attr 'unsafe-inline'" },
  /** Only frames that agree to it themselves. Firefox makes an exception for pages of extensions. */
  apart: { 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin' },
};
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

async function handle(req: IncomingMessage, res: ServerResponse) {
  const address = new URL(req.url ?? '/', ORIGIN);
  const { pathname } = address;
  if (await answer(req, res, address)) return;
  // What the extension has sent, for the tests. They run in other processes than this server
  if (pathname === '/seen') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(seen));
    return;
  }
  if (pathname === '/end-connection') {
    end(req);
    res.writeHead(204).end();
    return;
  }
  const drawing = /^\/site\/(\w+)\/(\w+)$/.exec(pathname);
  const page = drawing ? drawn(`${drawing[1]}/${drawing[2]}`) : pages[pathname];
  if (page) {
    res.writeHead(200, { 'Content-Type': TYPES['.html'], ...CAREFUL[address.search.slice(1)] }).end(page);
    return;
  }
  const root = resolve('tests/pages/dist');
  // The same pages again, at an address that counts as one of the five sites in the build for tests
  const file = join(root, pathname.replace(/^\/site\//, '/pages/'));
  if (file.startsWith(root) && existsSync(file) && extname(file)) {
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    return;
  }
  res.writeHead(404).end();
}

export function startServer(): Promise<Server> {
  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error('The test server failed', error);
      res.destroy();
    });
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(PORT, '127.0.0.1', () => done(server));
  });
}
