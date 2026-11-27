// Build the board: copy app/ to dist/ and stamp the build sha into the page.
//
//   node build.mjs [sha]
//
// With no sha it takes the commit that HEAD points at. The sha goes into the
// <meta name="build"> tag and into the footer's build-sha, so the page names
// the build it is (R6).

import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(root, 'app');
const outDir = path.join(root, 'dist');

const sha =
  process.argv[2] ||
  execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();

const TEXT = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.md']);

async function walk(dir, base = '') {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await walk(path.join(dir, entry.name), rel)));
    else out.push(rel);
  }
  return out;
}

await rm(outDir, { recursive: true, force: true });
await mkdir(path.join(outDir, 'app'), { recursive: true });

for (const rel of await walk(appDir)) {
  const from = path.join(appDir, rel);
  const to = path.join(outDir, 'app', rel);
  await mkdir(path.dirname(to), { recursive: true });
  if (TEXT.has(path.extname(rel).toLowerCase())) {
    const text = (await readFile(from, 'utf8')).replaceAll('__BUILD_SHA__', sha);
    await writeFile(to, text);
  } else {
    await writeFile(to, await readFile(from));
  }
}

const page = path.join(outDir, 'app', 'index.html');
const size = (await stat(page)).size;
console.log(`built ${sha} -> ${path.relative(root, outDir)}/app (index.html ${size} bytes)`);
