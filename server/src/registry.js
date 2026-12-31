'use strict';
// Libraries (static-registry compatible), their documentation, and project news.
const express = require('express');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');
const { csrfSync } = require('csrf-sync');
const { db } = require('./db');
const { getUser, requireAuth, requireActive, requireModerator } = require('./users');
const checkTar = require('./tar-check');

const { csrfSynchronisedProtection: csrf } = csrfSync({
  getTokenFromRequest: (req) => req.headers['x-csrf-token'],
});
const NAME = /^[a-z][a-z0-9_]{1,39}$/;
const VERSION = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const line = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
const md = (text) =>
  sanitizeHtml(marked.parse(text || ''), {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat('h1', 'h2'),
  });
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};
const all = (sql, ...p) => db.prepare(sql).all(...p);
const get = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

const page = (res, title, body) =>
  res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | Paxsy</title>
<link rel="icon" href="/assets/brand/paxsy-tab.svg?v=2.1.0" type="image/svg+xml"><link rel="stylesheet" href="/global.css?v=2.1.0"><link rel="stylesheet" href="/assets/registry.css"></head><body>
<a class="reg-logo" href="/" aria-label="Paxsy home"><img src="/assets/brand/paxsy-logo.svg" alt="Paxsy" width="44" height="44"></a>
<main class="reg">${body}</main><footer class="reg-foot"><a href="/libraries">Libraries</a><a href="/me">My libraries</a><a href="/news">News</a><a href="https://docs.paxsy.org/">Docs</a><a href="https://community.paxsy.org/">Community</a><a href="/account/">Account</a></footer><script src="/assets/js/registry.js" defer></script></body></html>`);
const missing = (res) => page(res.status(404), 'Not found', '<h1>Page not found</h1><p><a href="/libraries">Browse libraries</a></p>');

module.exports = async (app) => {
  for (const sql of [
    `packages (name VARCHAR(40) PRIMARY KEY, owner_id VARCHAR(64) NOT NULL, description VARCHAR(200) NOT NULL, latest VARCHAR(20) NULL, updated_at VARCHAR(30) NOT NULL)`,
    `package_versions (name VARCHAR(40), version VARCHAR(20), archive MEDIUMBLOB NOT NULL, sha256 CHAR(64) NOT NULL, created_at VARCHAR(30) NOT NULL, PRIMARY KEY (name, version))`,
    `package_docs (name VARCHAR(40), slug VARCHAR(60), title VARCHAR(200) NOT NULL, body MEDIUMTEXT NOT NULL, PRIMARY KEY (name, slug))`,
    `news (slug VARCHAR(60) PRIMARY KEY, title VARCHAR(200) NOT NULL, body MEDIUMTEXT NOT NULL, created_at VARCHAR(30) NOT NULL)`,
  ])
    await db.exec(`CREATE TABLE IF NOT EXISTS ${sql} ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  // packages.paxsy.org serves exactly the paths the CLI expects.
  app.use((req, res, next) => {
    if (req.hostname === 'packages.paxsy.org') req.url = '/registry' + req.url;
    next();
  });

  app.get('/registry/index.txt', async (req, res) => {
    const rows = await all('SELECT name, latest, description FROM packages WHERE latest IS NOT NULL ORDER BY name LIMIT 15000');
    res.type('text/plain').set('Cache-Control', 'no-cache');
    res.send(rows.map((r) => `${r.name} ${r.latest} ${r.description}\n`).join(''));
  });
  app.get('/registry/:file', async (req, res) => {
    const m = /^([a-z][a-z0-9_]+)(?:-(\d+\.\d+\.\d+))?\.tar\.gz(\.sha256)?$/.exec(req.params.file);
    if (!m) return res.sendStatus(404);
    const [, name, pinned, sum] = m;
    const version = pinned || (await get('SELECT latest FROM packages WHERE name=?', name))?.latest;
    const row = version && (await get('SELECT archive, sha256 FROM package_versions WHERE name=? AND version=?', name, version));
    if (!row) return res.sendStatus(404);
    res.set('Cache-Control', pinned ? 'public, max-age=86400' : 'no-cache');
    if (sum) return res.type('text/plain').send(`${row.sha256}  ${req.params.file.slice(0, -7)}\n`);
    res.type('application/gzip').send(row.archive);
  });

  // Returns the package if the signed-in user may edit it.
  const owned = async (req, res) => {
    const pkg = await get('SELECT * FROM packages WHERE name=?', req.params.name);
    if (!pkg) res.status(404).json({ error: 'Publish a version first.' });
    else if (pkg.owner_id !== String(req.currentUser.id)) res.status(403).json({ error: 'Only the owner can change this library.' });
    else return pkg;
  };
  const write = [csrf, requireAuth, requireActive];
  const text = express.text({ type: 'text/markdown', limit: '200kb' });

  app.post('/api/libraries/:name/versions', write, express.raw({ type: 'application/gzip', limit: '2mb' }), async (req, res) => {
    const { name } = req.params;
    const version = String(req.query.version || '');
    const description = line(req.query.description);
    if (!NAME.test(name) || !VERSION.test(version) || !description)
      return res.status(400).json({ error: 'Name: a-z, 0-9, _. Version: 1.2.3. Description is required.' });
    const problem = Buffer.isBuffer(req.body) ? checkTar(req.body) : 'Attach a .tar.gz file.';
    if (problem) return res.status(400).json({ error: problem });
    const now = new Date().toISOString();
    await run('INSERT IGNORE INTO packages (name, owner_id, description, updated_at) VALUES (?,?,?,?)', name, String(req.currentUser.id), description, now);
    const pkg = await owned(req, res);
    if (!pkg) return;
    if (pkg.latest && !newer(version, pkg.latest))
      return res.status(409).json({ error: `Version must be higher than ${pkg.latest}.` });
    const sha = crypto.createHash('sha256').update(req.body).digest('hex');
    const added = await run('INSERT IGNORE INTO package_versions VALUES (?,?,?,?,?)', name, version, req.body, sha, now);
    if (!added.changes) return res.status(409).json({ error: 'This version already exists.' });
    await run('UPDATE packages SET latest=?, description=?, updated_at=? WHERE name=?', version, description, now, name);
    res.status(201).json({ url: `/libraries/${name}` });
  });

  app.post('/api/libraries/:name/docs/:slug', write, text, async (req, res) => {
    if (!(await owned(req, res))) return;
    const { name, slug } = req.params;
    const title = line(req.query.title);
    if (!SLUG.test(slug) || !title || typeof req.body !== 'string' || !req.body.trim())
      return res.status(400).json({ error: 'Add a page address (a-z, 0-9, -), a title and text.' });
    await run('REPLACE INTO package_docs VALUES (?,?,?,?)', name, slug, title, req.body);
    res.json({ url: `/libraries/${name}/docs/${slug}` });
  });

  app.delete('/api/libraries/:name', csrf, requireAuth, requireModerator, async (req, res) => {
    for (const t of ['package_docs', 'package_versions', 'packages'])
      await run(`DELETE FROM ${t} WHERE name=?`, req.params.name);
    res.sendStatus(204);
  });

  app.post('/api/news/:slug', write, requireModerator, text, async (req, res) => {
    const title = line(req.query.title);
    if (!SLUG.test(req.params.slug) || !title || typeof req.body !== 'string' || !req.body.trim())
      return res.status(400).json({ error: 'Add an address, a title and text.' });
    const old = await get('SELECT created_at FROM news WHERE slug=?', req.params.slug);
    await run('REPLACE INTO news VALUES (?,?,?,?)', req.params.slug, title, req.body, old?.created_at || new Date().toISOString());
    res.json({ url: `/news/${req.params.slug}` });
  });

  const viewer = async (req) => (req.user ? await getUser(req.user.id) : null);
  const isMod = (u) => ['moderator', 'admin'].includes(u?.role);
  const del = (url, back, label) => `<button data-delete="${url}" data-back="${back}">${label}</button>`;
  const list = (rows) => rows.map((r) => `<article><h2><a href="/libraries/${r.name}">${r.name}</a> <small>${r.latest}</small></h2><p>${esc(r.description)}</p></article>`).join('');

  app.get('/api/hub', async (req, res) =>
    res.json({
      news: await all('SELECT slug, title, created_at FROM news ORDER BY created_at DESC LIMIT 3'),
      libraries: await all('SELECT name, latest, description FROM packages WHERE latest IS NOT NULL ORDER BY updated_at DESC LIMIT 5'),
    }));
  app.get('/api/raw/news/:slug', async (req, res) => res.json((await get('SELECT title, body FROM news WHERE slug=?', req.params.slug)) || {}));
  app.get('/api/raw/libraries/:name/docs/:slug', async (req, res) =>
    res.json((await get('SELECT title, body FROM package_docs WHERE name=? AND slug=?', req.params.name, req.params.slug)) || {}));
  app.delete('/api/libraries/:name/docs/:slug', write, async (req, res) => {
    if (!(await owned(req, res))) return;
    await run('DELETE FROM package_docs WHERE name=? AND slug=?', req.params.name, req.params.slug);
    res.sendStatus(204);
  });
  app.delete('/api/news/:slug', write, requireModerator, async (req, res) => {
    await run('DELETE FROM news WHERE slug=?', req.params.slug);
    res.sendStatus(204);
  });

  const profile = async (res, id, own) => {
    const user = await getUser(id);
    if (!user) return missing(res);
    const rows = await all('SELECT name, latest, description FROM packages WHERE owner_id=? AND latest IS NOT NULL ORDER BY updated_at DESC', String(id));
    page(res, user.displayName, `<h1>${own ? 'My libraries' : esc(user.displayName)}</h1>${own ? '<p><a href="/libraries/publish">Publish a library or a new version</a></p>' : ''}${list(rows) || '<p>No libraries published yet.</p>'}`);
  };
  app.get('/me', (req, res) => (req.user ? profile(res, req.user.id, true) : res.redirect('/account/?next=/me')));
  app.get('/authors/:id', (req, res) => profile(res, req.params.id, false));

  app.get('/libraries', async (req, res) => {
    const q = line(req.query.q);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await all('SELECT name, latest, description FROM packages WHERE latest IS NOT NULL AND (name LIKE ? OR description LIKE ?) ORDER BY updated_at DESC LIMIT 100', like, like);
    page(res, 'Libraries', `<h1>Libraries</h1><form><input name="q" value="${esc(q)}" aria-label="Search libraries"><button>Search</button></form>
<p><a href="/libraries/publish">Publish a library</a></p>
${list(rows) || `<p>${q ? 'Nothing matched. Try a shorter word.' : 'No libraries yet. Publish the first one.'}</p>`}`);
  });

  const field = (name, label, extra = 'required') => `<label>${label}<input name="${name}" ${extra}></label>`;
  const area = '<label>Text (Markdown)<textarea name="body" rows="12" required></textarea></label>';
  app.get('/libraries/publish', (req, res) =>
    page(res, 'Publish', `<h1>Publish a library</h1><p><a href="/account/">Sign in</a> first. The archive is a .tar.gz up to 2 MB with one top folder, made with <code>tar --format=ustar -czf lib.tar.gz mylib/</code></p>
<form data-send="version">${field('name', 'Name')}${field('version', 'Version', 'required placeholder="0.1.0"')}${field('description', 'Short description', 'required maxlength="200"')}${field('file', 'Archive', 'type="file" accept=".gz" required')}<button>Publish</button><output></output></form>
<h2>Write a documentation page</h2><p>Saving to an existing address replaces that page.</p>
<form data-send="doc">${field('name', 'Library name')}${field('slug', 'Page address', 'required placeholder="getting-started"')}${field('title', 'Title')}${area}<button>Save page</button><output></output></form>`));

  const library = async (req, res) => {
    const pkg = await get('SELECT * FROM packages WHERE name=? AND latest IS NOT NULL', req.params.name);
    if (!pkg) return missing(res);
    const docs = await all('SELECT slug, title FROM package_docs WHERE name=? ORDER BY title', pkg.name);
    const versions = await all('SELECT version FROM package_versions WHERE name=? ORDER BY created_at DESC', pkg.name);
    const doc = req.params.slug && (await get('SELECT title, body FROM package_docs WHERE name=? AND slug=?', pkg.name, req.params.slug));
    if (req.params.slug && !doc) return missing(res);
    const owner = await getUser(pkg.owner_id);
    const me = await viewer(req);
    const mine = me && String(me.id) === pkg.owner_id;
    const base = `/api/libraries/${pkg.name}`;
    const tools = [
      mine && `<a href="/libraries/publish?name=${pkg.name}">Add version or page</a>`,
      mine && doc && `<a href="/libraries/publish?name=${pkg.name}&slug=${req.params.slug}">Edit page</a> ${del(`${base}/docs/${req.params.slug}`, `/libraries/${pkg.name}`, 'Delete page')}`,
      isMod(me) && del(base, '/libraries', 'Delete library'),
    ].filter(Boolean).join(' ');
    page(res, doc ? `${doc.title}, ${pkg.name}` : pkg.name, `<h1><a href="/libraries/${pkg.name}">${pkg.name}</a> <small>${pkg.latest}</small></h1>
<p>${esc(pkg.description)}<br>By <a href="/authors/${esc(pkg.owner_id)}">${esc(owner?.displayName || 'deleted account')}</a></p><pre>paxsy install ${pkg.name}</pre><p>${tools}</p>
<nav>${docs.map((d) => `<a href="/libraries/${pkg.name}/docs/${d.slug}">${esc(d.title)}</a>`).join('') || 'No documentation yet.'}</nav>
${doc ? `<h2>${esc(doc.title)}</h2>${md(doc.body)}` : `<h2>Versions</h2><ul>${versions.map((v) => `<li><a href="/registry/${pkg.name}-${v.version}.tar.gz">${v.version}</a></li>`).join('')}</ul>`}`);
  };
  app.get('/libraries/:name', library);
  app.get('/libraries/:name/docs/:slug', library);

  app.get('/news', async (req, res) => {
    const rows = await all('SELECT slug, title, created_at FROM news ORDER BY created_at DESC LIMIT 50');
    page(res, 'News', `<h1>News</h1>${rows.map((n) => `<article><h2><a href="/news/${n.slug}">${esc(n.title)}</a></h2><small>${n.created_at.slice(0, 10)}</small></article>`).join('') || '<p>No news yet.</p>'}<p><a href="/news/write">Write a post (moderators)</a></p>`);
  });
  app.get('/news/write', (req, res) =>
    page(res, 'Write news', `<h1>Write a news post</h1><form data-send="news">${field('slug', 'Address', 'required placeholder="release-1-0"')}${field('title', 'Title')}${area}<button>Publish</button><output></output></form>`));
  app.get('/news/:slug', async (req, res) => {
    const n = await get('SELECT * FROM news WHERE slug=?', req.params.slug);
    if (!n) return missing(res);
    const tools = isMod(await viewer(req)) ? `<p><a href="/news/write?slug=${n.slug}">Edit</a> ${del(`/api/news/${n.slug}`, '/news', 'Delete')}</p>` : '';
    page(res, n.title, `<h1>${esc(n.title)}</h1><small>${n.created_at.slice(0, 10)}</small>${tools}${md(n.body)}`);
  });
};
