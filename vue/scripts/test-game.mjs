import { build } from 'esbuild';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const project = fileURLToPath(new URL('../', import.meta.url));
const source = join(project, 'tests');
const categories = ['unit', 'integration', 'stress'];
const entries = [];

for (const category of categories) {
  const directory = join(source, category);
  const files = await readdir(directory);

  entries.push(...files
    .filter(name => name.endsWith('.test.ts'))
    .map(name => join(directory, name)));
}

if (entries.length === 0) {
  throw new Error('No test files found');
}
const temporary = await mkdtemp(join(tmpdir(), 'inttech-tests-'));
try {
  await build({ entryPoints: entries, bundle: true, platform: 'node', format: 'esm', outdir: temporary, entryNames: "[name]", outExtension: { '.js': '.mjs' } });
  const tests = (await readdir(temporary)).filter(name => name.endsWith('.mjs')).map(name => join(temporary, name));
  const result = spawnSync(process.execPath, ['--test', ...tests], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  if (dirname(resolve(temporary)) === resolve(tmpdir())) await rm(temporary, { recursive: true, force: true });
}
