/**
 * Vercel build for the AIIMS backend (Build Output API v3).
 *
 * Why a bundle: some dependencies (otplib -> @scure/base, @noble/hashes) are
 * ESM-only and are loaded with require(). Vercel's Node launcher does not
 * support require() of ES modules, so esbuild compiles the app into a single
 * CommonJS file. Prisma stays external and is copied in with its engine.
 *
 * Run by vercel.json's buildCommand. Output: .vercel/output/
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = path.join(root, '.vercel', 'output');
const fnDir = path.join(out, 'functions', 'api.func');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(fnDir, { recursive: true });
fs.mkdirSync(path.join(out, 'static'), { recursive: true });

execSync('npx prisma generate', { cwd: root, stdio: 'inherit' });

execSync(
  [
    'npx --yes esbuild@0.21.5 vercel/entry.ts',
    '--bundle',
    '--platform=node',
    '--target=node22',
    '--format=cjs',
    '--external:@prisma/client',
    '--external:.prisma/client',
    `--outfile=${JSON.stringify(path.join(fnDir, 'index.js'))}`,
  ].join(' '),
  { cwd: root, stdio: 'inherit' }
);

// Prisma client + generated engine, resolved at runtime from the function's node_modules
for (const dep of ['@prisma/client', '.prisma/client']) {
  fs.cpSync(path.join(root, 'node_modules', dep), path.join(fnDir, 'node_modules', dep), {
    recursive: true,
  });
}

fs.writeFileSync(
  path.join(fnDir, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'index.js',
      launcherType: 'Nodejs',
      shouldAddHelpers: true,
      maxDuration: 60,
    },
    null,
    2
  )
);

fs.writeFileSync(path.join(out, 'static', 'robots.txt'), 'User-agent: *\nDisallow: /\n');

fs.writeFileSync(
  path.join(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [{ handle: 'filesystem' }, { src: '/(.*)', dest: '/api' }],
    },
    null,
    2
  )
);

console.log('[vercel-build] Build Output written to', out);
