import { checkFresh } from './fresh.ts';
import { startServer } from './server.ts';

/** Playwright runs this once before all tests and calls the result after them. */
export default async function setup() {
  checkFresh();
  const server = await startServer();
  return async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  };
}
