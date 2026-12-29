#!/usr/bin/env node
// Publish a new Paxsy release to the website.
//
//   node tools/release.mjs <path-to-paxsy-repo> --version 1.0.4 [--vsix file.vsix] [--tarball paxsy-1.0.4.tar.gz]
//
// It finds the documentation, LICENSE, Vim files and (optionally) the VS Code extension and the release
// tarball inside the repository, copies them into the site, rebuilds the three SKILLS.zip archives from
// skills/ plus the new documentation, updates the version shown on the home page and the sitemap.
// Afterwards upload the site folder to the server and restart it (see DEPLOY.md).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2),
  flag = (n) => {
    const i = args.indexOf(n);
    return i < 0 ? null : args.splice(i, 2)[1];
  };
const version = flag('--version'),
  vsixArg = flag('--vsix'),
  tarArg = flag('--tarball'),
  repo = args[0];
if (!repo || !/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('Usage: node tools/release.mjs <paxsy-repo> --version 1.0.4 [--vsix file] [--tarball file]');
  process.exit(1);
}

// The list of documents lives in docs.json (edit it, then run this script).
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs.json'), 'utf8')).docs;
const DOCS = MANIFEST.filter((d) => d.file !== 'LICENSE').map((d) => d.file);
const SKIP = new Set(['node_modules', '.git', 'build', 'target', 'debug']);
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
};
const files = walk(path.resolve(repo));
const find = (test) => files.find((f) => test(f.split(path.sep).join('/')));
const put = (src, dest) => {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
};
const log = (ok, what) => console.log(`${ok ? ' ok ' : 'skip'}  ${what}`);
const site = (...p) => path.join(ROOT, ...p);

// ---- documentation, license, Vim files
const docPaths = {};
for (const d of DOCS) {
  const f = find((p) => p.endsWith('/' + d));
  docPaths[d] = f;
  if (f) put(f, site('downloads', d));
  log(!!f, d);
}
const license =
  find((p) => /\/LICENSE$/.test(p) && p.split('/').length - path.resolve(repo).split(path.sep).length <= 1) ||
  find((p) => /\/LICENSE$/.test(p));
if (license) put(license, site('downloads', 'LICENSE'));
log(!!license, 'LICENSE');
for (const kind of ['syntax', 'ftdetect']) {
  const f = find((p) => p.endsWith(`/${kind}/px.vim`));
  if (f) put(f, site('downloads', 'vim', kind, 'px.vim'));
  log(!!f, `vim/${kind}/px.vim`);
}

// ---- VS Code extension
const vsix = vsixArg
  ? path.resolve(vsixArg)
  : files
      .filter((f) => f.endsWith('.vsix'))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (vsix) {
  put(vsix, site('downloads', 'vscode', `paxsy-language-${version}.vsix`));
  put(vsix, site('downloads', 'vscode', 'paxsy-language.vsix'));
}
log(!!vsix, 'VS Code extension (.vsix)');

// ---- release tarball + checksums
if (tarArg) {
  for (const name of [`paxsy-${version}.tar.gz`, 'paxsy.tar.gz']) {
    const dest = site('releases', name);
    put(path.resolve(tarArg), dest);
    fs.writeFileSync(
      dest + '.sha256',
      `${crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex')}  ${name}\n`,
    );
  }
}
log(!!tarArg, 'release tarball and .sha256 files');

// ---- SKILLS.zip for each assistant
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function zip(entries) {
  const d = new Date(),
    time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts = [],
    central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nm = Buffer.from(name),
      comp = zlib.deflateRawSync(data),
      crc = crc32(data),
      lh = Buffer.alloc(30),
      ch = Buffer.alloc(46);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nm.length, 26);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(0x031e, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nm.length, 28);
    ch.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    ch.writeUInt32LE(offset, 42);
    parts.push(lh, nm, comp);
    central.push(ch, nm);
    offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
const refPrefix = { claude: 'paxsy/references/', gpt: 'references/', grok: 'references/' };
for (const m of Object.keys(refPrefix)) {
  const base = site('skills', m),
    entries = walk(base).map((f) => ({
      name: path.relative(base, f).split(path.sep).join('/'),
      data: Buffer.from(fs.readFileSync(f, 'utf8').replaceAll('{{VERSION}}', version)),
    }));
  for (const f of walk(site('skills', 'shared')))
    entries.push({
      name: (m === 'claude' ? 'paxsy/' : 'knowledge/') + path.basename(f),
      data: Buffer.from(fs.readFileSync(f, 'utf8').replaceAll('{{VERSION}}', version)),
    });
  for (const d of MANIFEST.filter((x) => x.skills).map((x) => x.file)) {
    const f = fs.existsSync(site('downloads', d)) && site('downloads', d);
    if (f) entries.push({ name: refPrefix[m] + d, data: fs.readFileSync(f) });
  }
  fs.mkdirSync(site('downloads', 'skills', m), { recursive: true });
  fs.writeFileSync(site('downloads', 'skills', m, 'SKILLS.zip'), zip(entries));
  log(true, `skills/${m}/SKILLS.zip (${entries.length} files)`);
}

// ---- home page blocks, footer links, version
const today = new Date().toISOString().slice(0, 10); // the sitemap is generated by the server
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const learn =
  '<!--learn-->' +
  MANIFEST.map((d) => `<a href="https://docs.paxsy.org/${d.slug}">${esc(d.short)}</a>`).join('') +
  '<!--/learn-->';
// Cards use the same table grid as the rest of the site.
const docsIndex =
  '<!--docs-list-->' +
  MANIFEST.map(
    (d) =>
      `<article class="feature-card"><h2>${esc(d.title)}</h2><p>${esc(d.summary || '')}</p><p class="card-links"><a class="text-action" href="/${d.slug}">Read ↗</a> <a class="text-action" href="/downloads/${d.file}" download aria-label="Download ${esc(d.title)}">Download ↓</a></p></article>`,
  ).join('') +
  '<!--/docs-list-->';
for (const f of walk(ROOT).filter(
  (p) => p.endsWith('.html') && !p.includes(`${path.sep}node_modules${path.sep}`),
)) {
  const before = fs.readFileSync(f, 'utf8');
  const after = before
    .replace(/<!--learn-->.*?<!--\/learn-->/s, () => learn)
    .replace(/<!--docs-list-->.*?<!--\/docs-list-->/s, () => docsIndex)
    .replace(/<!--v-->.*?<!--\/v-->/g, `<!--v-->${version}<!--/v-->`);
  if (after !== before) fs.writeFileSync(f, after);
}
fs.writeFileSync(site('version.json'), JSON.stringify({ version, date: today }, null, 2) + '\n');
log(true, `home page, footers and version.json updated to ${version} (${MANIFEST.length} documents)`);
console.log('\nNext: upload the site folder to the host and redeploy (see DEPLOY.md).');
