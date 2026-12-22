import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const serverRoot = resolve(__dirname, '..');
const outfile = resolve(serverRoot, 'dist/server.mjs');

mkdirSync(dirname(outfile), { recursive: true });

await esbuild.build({
  entryPoints: [resolve(serverRoot, 'src/index.ts')],
  outfile,
  bundle: true,
  alias: {
    '@duel-masters/contracts': resolve(serverRoot, '..', 'packages/contracts'),
    '@duel-masters': resolve(serverRoot, '..', 'packages/domain')
  },
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  minify: false,
  external: ['pg', 'pg-native'],
  banner: {
    js: "import { createRequire as __dmCreateRequire } from 'node:module'; const require = __dmCreateRequire(import.meta.url);"
  },
  logLevel: 'info'
});
