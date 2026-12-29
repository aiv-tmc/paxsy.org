'use strict';
// Server-rendered pages: documentation, community posts, robots.txt and sitemaps.
// The page is chosen by hostname (docs.*, community.* or the main site).

const fs = require('node:fs');
const path = require('node:path');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');
const { db } = require('./db');
const { getUser } = require('./users');

const ROOT = path.resolve(__dirname, '../..');
let BASE = 'https://paxsy.org';
let DOCS_BASE = 'https://docs.paxsy.org';
let COMMUNITY_BASE = 'https://community.paxsy.org';
const DOCS = Object.fromEntries(
  require('../../docs.json').docs.map((doc) => [doc.slug, { file: doc.file, title: doc.title }]),
);
const SLUGS = Object.fromEntries(Object.entries(DOCS).map(([slug, doc]) => [doc.file, slug]));
const esc = (value) =>
  String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (template, vars) => template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
const ld = (value) =>
  `<script type="application/ld+json">${JSON.stringify(value).replace(/</g, '\\u003c')}</script>`;
const files = new Map();
// Templates and documents are read once and kept in memory.
const read = (...parts) => {
  const key = parts.join('/');
  if (!files.has(key)) files.set(key, fs.readFileSync(path.join(ROOT, ...parts), 'utf8'));
  return files.get(key);
};
const plain = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
// Allow only the HTML that Markdown can produce; images must be our own uploads.
const markdownSanitize = (html) =>
  sanitizeHtml(html, {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'img',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'del',
      'input',
    ],
    allowedAttributes: {
      a: ['href', 'name', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'loading'],
      code: ['class'],
      pre: ['class'],
      th: ['align'],
      td: ['align'],
      input: ['type', 'checked', 'disabled'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attrs) => ({
        tagName,
        attribs: {
          ...attrs,
          rel: 'nofollow noopener',
          ...(attrs.href && /^https?:/i.test(attrs.href) ? { target: '_blank' } : {}),
        },
      }),
      input: (tagName, attrs) => ({
        tagName,
        attribs: { type: 'checkbox', disabled: 'disabled', ...(attrs.checked ? { checked: 'checked' } : {}) },
      }),
    },
    exclusiveFilter: (frame) =>
      frame.tag === 'img' && !/^\/uploads\/[0-9a-f-]{36}\.(png|jpg|gif|webp)$/i.test(frame.attribs.src || ''),
  });
function renderMarkdown(source, { docs = false } = {}) {
  const renderer = new marked.Renderer();
  renderer.html = (raw) => esc(raw); // Markdown is the only authoring format; raw HTML is displayed as text.
  let html = markdownSanitize(marked.parse(source, { renderer, gfm: true, breaks: false, async: false }));
  if (docs) {
    for (const [file, slug] of Object.entries(SLUGS)) {
      const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      html = html.replace(
        new RegExp(`href="${escaped}(#[^"]*)?"`, 'g'),
        (_, hash = '') => `href="/${slug}${hash}"`,
      );
    }
  }
  return html;
}
const cache = new Map();
function docsNavigation(active) {
  return Object.entries(DOCS)
    .map(([key, doc]) => {
      const current = key === active ? ' aria-current="page"' : '';
      return `<a href="/${key}"${current}>${esc(doc.title)}</a>`;
    })
    .join('');
}
function docPage(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const doc = DOCS[slug];
  if (!doc) return null;
  const raw = read('downloads', doc.file);
  const body = doc.file.endsWith('.md')
    ? renderMarkdown(raw, { docs: true })
    : `<pre><code>${esc(raw)}</code></pre>`;
  const lead = plain((body.match(/<p>([\s\S]*?)<\/p>/) || [, ''])[1]);
  const title = `${doc.title} · Paxsy documentation`;
  const url = `${DOCS_BASE}/${slug}`;
  const description = (lead || doc.title).slice(0, 155);
  const html = fill(read('view.html'), {
    TITLE: esc(title),
    DESC: esc(description),
    URL: url,
    BODY: body,
    DOCS_HOME: `${DOCS_BASE}/`,
    DOCS_NAV: docsNavigation(slug),
    DOC_DOWNLOAD: `/downloads/${encodeURIComponent(doc.file)}`,
    LD: ld({
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: doc.title,
      url,
      inLanguage: 'en',
      isPartOf: { '@type': 'WebSite', name: 'Paxsy documentation', url: DOCS_BASE },
      publisher: { '@type': 'Organization', name: 'Paxsy', url: BASE },
    }),
  });
  cache.set(slug, html);
  return html;
}
async function postPage(id) {
  const post = await db
    .prepare(
      "SELECT p.title,p.body,p.images,p.created_at AS createdAt,u.display_name AS author FROM posts p JOIN users u ON u.id=p.author_id WHERE p.id=? AND p.kind='question' AND p.deleted_at IS NULL AND u.deleted_at IS NULL",
    )
    .get(id);
  const template = read('community', 'post.html');
  if (!post)
    return {
      status: 404,
      html: fill(template, {
        TITLE: 'Post not found · Paxsy community',
        DESC: 'This post does not exist or was removed.',
        URL: `${COMMUNITY_BASE}/`,
        HEAD: '<meta name="robots" content="noindex">',
        POST: 'This post does not exist or was removed.',
      }),
    };
  const url = `${COMMUNITY_BASE}/post/${encodeURIComponent(id)}`;
  const text = post.body.replace(/\s+/g, ' ').trim();
  let pictures = [];
  try {
    pictures = JSON.parse(post.images || '[]');
  } catch {}
  let markdownBody = post.body;
  for (const file of pictures)
    if (!markdownBody.includes(`/uploads/${file}`)) markdownBody += `\n\n![Image](/uploads/${file})`;
  const body = `<div class="prose">${renderMarkdown(markdownBody.slice(0, 12000))}</div>`;
  return {
    status: 200,
    html: fill(template, {
      TITLE: esc(`${post.title} · Paxsy community`),
      DESC: esc(text.slice(0, 155)),
      URL: url,
      HEAD:
        (pictures[0]
          ? `<meta property="og:image" content="${COMMUNITY_BASE}/uploads/${esc(pictures[0])}">`
          : '') +
        ld({
          '@context': 'https://schema.org',
          '@type': 'DiscussionForumPosting',
          headline: post.title,
          text: text.slice(0, 1000),
          datePublished: post.createdAt,
          url,
          author: { '@type': 'Person', name: post.author },
        }),
      POST: `<div class="post-main"><h1 class="post-title">${esc(post.title)}</h1>${body}</div>`,
    }),
  };
}

module.exports = (app, urls = {}) => {
  BASE = urls.BASE_URL || BASE;
  DOCS_BASE = urls.DOCS_URL || DOCS_BASE;
  COMMUNITY_BASE = urls.COMMUNITY_URL || COMMUNITY_BASE;
  const isDocsHost = (req) => req.hostname === new URL(DOCS_BASE).hostname;
  const isCommunityHost = (req) => req.hostname === new URL(COMMUNITY_BASE).hostname;

  app.get('/docs-index', (req, res) => {
    if (isDocsHost(req) && req.originalUrl !== '/') return res.redirect(301, `${DOCS_BASE}/`);
    res.sendFile(path.join(ROOT, 'docs-site', 'index.html'));
  });
  app.get('/index.html', (req, res) => res.redirect(301, BASE + '/'));
  app.get('/view.html', (req, res) =>
    res.redirect(301, SLUGS[req.query.f] ? `${DOCS_BASE}/${SLUGS[req.query.f]}` : DOCS_BASE),
  );
  app.get('/docs', (req, res) => res.redirect(301, DOCS_BASE + '/'));
  app.get('/docs/:slug', (req, res) => {
    if (!isDocsHost(req)) return res.redirect(301, `${DOCS_BASE}/${encodeURIComponent(req.params.slug)}`);
    const html = docPage(req.params.slug);
    if (!html) return res.status(404).type('text').send('This document does not exist.');
    res.set('Cache-Control', 'public, max-age=300').type('html').send(html);
  });

  app.get(['/community', '/community/'], (req, res) =>
    isCommunityHost(req)
      ? req.originalUrl === '/'
        ? res.sendFile(path.join(ROOT, 'community', 'index.html'))
        : res.redirect(301, `${COMMUNITY_BASE}/`)
      : res.redirect(301, `${COMMUNITY_BASE}/`),
  );
  app.get('/community/index.html', (req, res) => res.redirect(301, `${COMMUNITY_BASE}/`));
  app.get('/community/new.html', (req, res) => res.redirect(301, `${COMMUNITY_BASE}/new`));
  app.get('/community/moderation.html', (req, res) => res.redirect(301, `${COMMUNITY_BASE}/moderation`));
  app.get('/community/post.html', (req, res) =>
    res.redirect(
      301,
      req.query.id ? `${COMMUNITY_BASE}/post/${encodeURIComponent(req.query.id)}` : `${COMMUNITY_BASE}/`,
    ),
  );

  // Private pages: the session is checked before the HTML is sent.
  const gate = (file, moderators) => async (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    if (!req.isAuthenticated?.()) {
      const nextPath = file === 'new.html' ? '/community/new' : '/community/moderation';
      return res.redirect(`${BASE}/account/?next=${encodeURIComponent(nextPath)}`);
    }
    if (moderators && !['moderator', 'admin'].includes((await getUser(req.user.id))?.role))
      return res.status(404).type('text').send('Not found');
    res.sendFile(path.join(ROOT, 'community', file));
  };
  app.get('/community/new', (req, res, next) =>
    isCommunityHost(req)
      ? gate('new.html', false)(req, res, next)
      : res.redirect(301, `${COMMUNITY_BASE}/new`),
  );
  app.get('/community/moderation', (req, res, next) =>
    isCommunityHost(req)
      ? gate('moderation.html', true)(req, res, next)
      : res.redirect(301, `${COMMUNITY_BASE}/moderation`),
  );
  app.get('/community/post/:id', async (req, res) => {
    if (!isCommunityHost(req))
      return res.redirect(301, `${COMMUNITY_BASE}/post/${encodeURIComponent(req.params.id)}`);
    const result = await postPage(req.params.id);
    res.status(result.status).type('html').send(result.html);
  });

  app.get('/favicon.ico', (req, res) =>
    res.type('image/x-icon').sendFile(path.join(ROOT, 'assets', 'brand', 'favicon.ico')),
  );
  app.get('/robots.txt', (req, res) => {
    const sitemap = isDocsHost(req)
      ? `${DOCS_BASE}/sitemap.xml`
      : isCommunityHost(req)
        ? `${COMMUNITY_BASE}/sitemap.xml`
        : `${BASE}/sitemap.xml`;
    res
      .type('text/plain')
      .send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /account/\nSitemap: ${sitemap}\n`);
  });
  app.get('/sitemap.xml', async (req, res) => {
    const stamp = new Date().toISOString().slice(0, 10);
    let urlsList;
    if (isDocsHost(req))
      urlsList = [
        [`${DOCS_BASE}/`, stamp],
        ...Object.keys(DOCS).map((slug) => [`${DOCS_BASE}/${slug}`, stamp]),
      ];
    else if (isCommunityHost(req)) {
      urlsList = [[`${COMMUNITY_BASE}/`, stamp]];
      const posts = await db
        .prepare(
          "SELECT p.id,COALESCE(p.edited_at,p.created_at) AS at FROM posts p JOIN users u ON u.id=p.author_id WHERE p.kind='question' AND p.deleted_at IS NULL AND u.deleted_at IS NULL ORDER BY p.created_at DESC LIMIT 5000",
        )
        .all();
      for (const post of posts)
        urlsList.push([`${COMMUNITY_BASE}/post/${post.id}`, String(post.at).slice(0, 10)]);
    } else return res.type('application/xml').sendFile(path.join(ROOT, 'sitemap.xml'));
    res
      .type('application/xml')
      .send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urlsList.map(([url, date]) => `<url><loc>${esc(url)}</loc><lastmod>${date}</lastmod></url>`).join('')}</urlset>\n`,
      );
  });
};

module.exports.SLUGS = SLUGS;
