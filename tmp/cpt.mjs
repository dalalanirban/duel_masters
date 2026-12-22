import { writeFileSync, rmSync, mkdirSync } from 'node:fs';

const base = 'C:\\Github\\duel_masters\\tmp\\cpt';
rmSync(base, { recursive: true, force: true });
mkdirSync(base + '/pkg', { recursive: true });
mkdirSync(base + '/consumer', { recursive: true });

writeFileSync(base + '/pkg/profile.ts', 'export const P = 1;\n');
writeFileSync(base + '/pkg/index.ts', 'export * from "./profile.ts";\n');

async function run(label, exports) {
  writeFileSync(base + '/pkg/package.json', JSON.stringify({ name: '@x/pkg', exports }, null, 2));
  const code = "Promise.resolve().then(()=>import('@x/pkg/profile.ts')).then(()=>console.log('OK')).catch(e=>console.log(e.code))";
  let out;
  try {
    out = execSync('node --input-type=module -e "' + code + '"', {
      cwd: base + '/consumer', encoding: 'utf8'
    }).trim();
  } catch (e) {
    out = 'err';
  }
  console.log('[' + label + '] -> ' + out);
}

import { execSync } from 'node:child_process';

await run('exact "./profile.ts"', { './profile.ts': './profile.ts' });
await run('glob "./profile*"', { './profile*': './profile*' });
await run('glob "./profile/*"', { './profile/*': './profile/*' });
await run('exact "./profile.js"', { './profile.js': './profile.ts' });
