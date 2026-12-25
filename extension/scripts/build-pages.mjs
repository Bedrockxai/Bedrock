// Builds the pages with real editors that the browser tests type into (tests/pages).
import { build } from 'vite';

await build({ configFile: 'tests/pages/vite.config.ts', logLevel: 'warn' });
console.log('test pages: built');
