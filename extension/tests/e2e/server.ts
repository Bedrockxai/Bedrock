import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';

/** Test pages and, later, a stand-in for the Bedrock server. Only for tests, only on this machine. */
export const PORT = 4599;
export const ORIGIN = `http://127.0.0.1:${PORT}`;

const pages: Record<string, string> = {
  '/plain': '<!doctype html><html lang="en"><title>Plain page</title><h1>Plain page</h1><p>Nothing to type in here.</p></html>',
};
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };

function handle(req: IncomingMessage, res: ServerResponse) {
  const { pathname } = new URL(req.url ?? '/', ORIGIN);
  const page = pages[pathname];
  if (page) {
    res.writeHead(200, { 'Content-Type': TYPES['.html'] }).end(page);
    return;
  }
  const root = resolve('tests/pages/dist');
  const file = join(root, pathname);
  if (file.startsWith(root) && existsSync(file) && extname(file)) {
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    return;
  }
  res.writeHead(404).end();
}

export function startServer(): Promise<Server> {
  const server = createServer(handle);
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(PORT, '127.0.0.1', () => done(server));
  });
}
