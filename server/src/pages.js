'use strict';
// Clean URLs, server-rendered documentation and community post pages, dynamic sitemap.
const fs = require('node:fs');
const path = require('node:path');
const { marked } = require('marked');
const { db } = require('./db');
const { getUser } = require('./users');

const ROOT = path.resolve(__dirname, '../..');
const BASE = (process.env.APP_BASE_URL || 'https://paxsy.org').replace(/\/$/, '');
const DOCS = Object.fromEntries(require('../../docs.json').docs.map(d => [d.slug, { file: d.file, title: d.title }]));
const SLUGS = Object.fromEntries(Object.entries(DOCS).map(([slug, d]) => [d.file, slug]));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (tpl, vars) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
const ld = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
const files = new Map();   // page templates never change while the server runs
const read = (...p) => { const k = p.join('/'); if (!files.has(k)) files.set(k, fs.readFileSync(path.join(ROOT, ...p), 'utf8')); return files.get(k); };
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();

function markdown(src) {
  const seen = {}, r = new marked.Renderer();
  r.heading = (text, level, raw) => {
    let id = raw.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    seen[id] = (seen[id] || 0) + 1; if (seen[id] > 1) id += '-' + (seen[id] - 1);
    return `<h${level} id="${esc(id)}">${text}</h${level}>\n`;
  };
  r.html = html => esc(html);                      // raw HTML in the documents is shown as text, never executed
  r.link = (href, title, text) => {
    let h = href || '';
    const doc = h.match(/^(\w+\.md)(#.*)?$/);
    if (doc && SLUGS[doc[1]]) h = `/docs/${SLUGS[doc[1]]}${doc[2] || ''}`;
    return `<a href="${esc(h)}"${title ? ` title="${esc(title)}"` : ''}${/^https?:/.test(h) ? ' rel="noopener"' : ''}>${text}</a>`;
  };
  return marked.parse(src, { renderer: r, async: false, mangle: false, headerIds: false });
}

// Posts are written by visitors: raw HTML is shown as text, links must be http(s) or mailto, images must be our own uploads.
function postMarkdown(src) {
  const r = new marked.Renderer();
  r.html = html => esc(html);
  r.link = (href, title, text) => /^(https?:\/\/|mailto:)/i.test(href || '') ? `<a href="${esc(href)}" rel="nofollow ugc noopener" target="_blank">${text}</a>` : text;
  r.image = (href, title, text) => /^\/uploads\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/.test(href || '') ? `<img src="${esc(href)}" alt="${esc(text || '')}" loading="lazy">` : esc(text || '');
  return marked.parse(src, { renderer: r, async: false, mangle: false, headerIds: false, breaks: true });
}

const cache = new Map();
function docPage(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const d = DOCS[slug]; if (!d) return null;
  const raw = read('downloads', d.file);
  const body = d.file.endsWith('.md') ? markdown(raw) : `<pre><code class="language-text">${esc(raw)}</code></pre>`;
  const lead = plain((body.match(/<p>([\s\S]*?)<\/p>/) || [, ''])[1]);
  const title = `${d.title} · Paxsy documentation`, url = `${BASE}/docs/${slug}`, desc = (lead || d.title).slice(0, 155);
  const html = fill(read('view.html'), {
    TITLE: esc(title), DESC: esc(desc), URL: url, BODY: body,
    LD: ld({ '@context': 'https://schema.org', '@type': 'TechArticle', headline: d.title, url, inLanguage: 'en', isPartOf: { '@type': 'WebSite', name: 'Paxsy', url: BASE }, publisher: { '@type': 'Organization', name: 'Paxsy', url: BASE } })
  });
  cache.set(slug, html); return html;
}

function postPage(id) {
  const p = db.prepare("SELECT p.title, p.body, p.images, p.created_at AS createdAt, u.display_name AS author FROM posts p JOIN users u ON u.id=p.author_id WHERE p.id=? AND p.kind='question' AND p.deleted_at IS NULL AND u.deleted_at IS NULL").get(id);
  const tpl = read('community', 'post.html');
  if (!p) return { status: 404, html: fill(tpl, { TITLE: 'Post not found · Paxsy community', DESC: 'This post does not exist or was removed.', URL: `${BASE}/community/`, HEAD: '<meta name="robots" content="noindex">', POST: 'This post does not exist or was removed.' }) };
  const url = `${BASE}/community/post/${encodeURIComponent(id)}`, text = p.body.replace(/\s+/g, ' ').trim();
  let pics = []; try { pics = JSON.parse(p.images || '[]'); } catch {}
  const gallery = pics.length ? `<div class="gallery g${Math.min(pics.length, 4)}">${pics.map(f => `<a href="/uploads/${f}" target="_blank" rel="noopener"><img src="/uploads/${f}" alt="" loading="lazy"></a>`).join('')}</div>` : '';
  const body = gallery + `<div class="prose">${postMarkdown(p.body.slice(0, 12000))}</div>`;
  return { status: 200, html: fill(tpl, {
    TITLE: esc(`${p.title} · Paxsy community`), DESC: esc(text.slice(0, 155)), URL: url,
    HEAD: (pics[0] ? `<meta property="og:image" content="${BASE}/uploads/${pics[0]}">` : '') + ld({ '@context': 'https://schema.org', '@type': 'DiscussionForumPosting', headline: p.title, text: text.slice(0, 1000), datePublished: p.createdAt, url, author: { '@type': 'Person', name: p.author } }),
    POST: `<div class="post-main"><h1 class="post-title">${esc(p.title)}</h1>${body}</div>`
  }) };
}

module.exports = app => {
  // old addresses keep working and lead to the clean ones
  for (const [from, to] of [['/index.html', '/'], ['/community/index.html', '/community/'], ['/account/index.html', '/account/'], ['/community/new.html', '/community/new'], ['/community/moderation.html', '/community/moderation'], ['/docs', '/#docs']]) app.get(from, (req, res) => res.redirect(301, to));
  app.get('/view.html', (req, res) => res.redirect(301, SLUGS[req.query.f] ? `/docs/${SLUGS[req.query.f]}` : '/#docs'));
  app.get('/community/post.html', (req, res) => res.redirect(301, req.query.id ? `/community/post/${encodeURIComponent(req.query.id)}` : '/community/'));

  // These pages are never shown to a visitor who is not signed in (nor, for moderation, to a non-moderator).
  const gate = (file, moderators) => (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    if (!req.isAuthenticated?.()) return res.redirect(`/account/?next=${encodeURIComponent(req.path)}`);
    if (moderators && !['moderator', 'admin'].includes(getUser(req.user.id)?.role)) return res.status(404).type('text').send('Not found');
    res.sendFile(path.join(ROOT, 'community', file));
  };
  app.get('/community/new', gate('new.html', false));
  app.get('/community/moderation', gate('moderation.html', true));
  app.get('/community/post/:id', (req, res) => { const r = postPage(req.params.id); res.status(r.status).type('html').send(r.html); });
  app.get('/docs/:slug', (req, res) => {
    const html = docPage(req.params.slug);
    if (!html) return res.status(404).type('text').send('This document does not exist.');
    res.set('Cache-Control', 'public, max-age=300').type('html').send(html);
  });

  app.get('/favicon.ico', (req, res) => res.type('png').sendFile(path.join(ROOT, 'assets', 'brand', 'favicon-48.png')));
  app.get('/sitemap.xml', (req, res) => {
    let stamp = new Date().toISOString().slice(0, 10);
    try { stamp = JSON.parse(read('version.json')).date || stamp; } catch {}
    const urls = [['/', stamp], ['/community/', stamp], ...Object.keys(DOCS).map(s => [`/docs/${s}`, stamp])];
    for (const p of db.prepare("SELECT p.id, COALESCE(p.edited_at, p.created_at) AS at FROM posts p JOIN users u ON u.id=p.author_id WHERE p.kind='question' AND p.deleted_at IS NULL AND u.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 5000").all()) urls.push([`/community/post/${p.id}`, String(p.at).slice(0, 10)]);
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(([u, d]) => `<url><loc>${esc(BASE + u)}</loc><lastmod>${d}</lastmod></url>`).join('')}</urlset>\n`);
  });
};
module.exports.SLUGS = SLUGS;
