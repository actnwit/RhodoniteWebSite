// Builds the Rhodonite bundle used by the live samples in public/examples/.
//
// The samples are plain static files (no bundler), while the site's demos import
// `rhodonite` through Vite. Both must run the same engine, so the bundle is
// generated from the installed dependency on every build/dev run: the version in
// package.json is the single source of truth, and nobody has to bump a URL by hand.
//
// Only the single-file bundle works in the samples: the CDN's `+esm` builds drop
// Rhodonite's module registration, which makes `engine.process` throw
// "No WebGL rendering strategy for render backend 'WebGL2'".
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'node_modules/rhodonite/dist/esm/index.js');
const packageJson = path.join(root, 'node_modules/rhodonite/package.json');
const outDir = path.join(root, 'public/vendor');

if (!fs.existsSync(entry)) {
  console.error(`[samples] rhodonite is not installed: ${entry}`);
  process.exit(1);
}

const { version } = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
const bundleName = `rhodonite-${version}.js`;

fs.mkdirSync(outDir, { recursive: true });
await build({
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  minify: true,
  legalComments: 'none',
  outfile: path.join(outDir, bundleName),
});

for (const file of fs.readdirSync(outDir)) {
  if (/^rhodonite-.+\.js$/.test(file) && file !== bundleName) {
    fs.rmSync(path.join(outDir, file));
    console.log(`[samples] removed stale bundle ${file}`);
  }
}

const examplesDir = path.join(root, 'public/examples');
const specifier = `/vendor/${bundleName}`;
for (const name of fs.readdirSync(examplesDir)) {
  const file = path.join(examplesDir, name, 'main.js');
  if (!fs.existsSync(file)) continue;
  const source = fs.readFileSync(file, 'utf8');
  const updated = source.replace(/\/vendor\/rhodonite-[\w.-]+\.js/g, specifier);
  if (updated !== source) {
    fs.writeFileSync(file, updated);
    console.log(`[samples] ${name}: import -> ${specifier}`);
  }
}

const size = (fs.statSync(path.join(outDir, bundleName)).size / 1048576).toFixed(2);
console.log(`[samples] ${bundleName} (${size} MB) from rhodonite@${version}`);
