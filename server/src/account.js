'use strict';
// Community search, AI moderation and search rate limits.
const crypto = require('node:crypto'),
  fs = require('node:fs'),
  path = require('node:path');
const { db } = require('./db');
const { now, uid, clean, requireAuth, requireActive } = require('./users');
const { csrfSync } = require('csrf-sync');
const { csrfSynchronisedProtection: csrf } = csrfSync({
  getTokenFromRequest: (r) => r.headers['x-csrf-token'],
});
const { rateLimit } = require('express-rate-limit');
const sections = require('../../docs.json')
  .docs.filter((d) => d.search)
  .map((d) => d.file)
  .flatMap((file) =>
    fs
      .readFileSync(path.resolve(__dirname, '../../downloads', file), 'utf8')
      .split(/\n(?=##+ )/)
      .map((text) => ({ file, text })),
  );
const spent = new Map();
const aiBudget = (req) => {
  const id = req.isAuthenticated?.() ? 'u' + req.user.id : 'i' + req.ip,
    cap = id[0] === 'u' ? 60 : 10,
    now = Date.now(),
    e = spent.get(id);
  if (!e || now - e.at > 36e5) {
    spent.set(id, { at: now, n: 1 });
    if (spent.size > 5000) for (const [k, v] of spent) if (now - v.at > 36e5) spent.delete(k);
    return true;
  }
  return ++e.n <= cap;
};
module.exports = (app) => {
  const limit = (max) => rateLimit({ windowMs: 15 * 60 * 1000, limit: max });
  const ask = require('./ai');
  app.all(['/api/posts', '/api/posts/:id', '/api/posts/:id/comments'], limit(40), async (req, res, next) => {
    if (!['POST', 'PATCH'].includes(req.method) || !req.isAuthenticated?.()) return next();
    const text = `${req.body.title || ''}\n${req.body.body || ''}`;
    let reason = null;
    if ((text.match(/https?:\/\//g) || []).length > 3 || /(.)\1{20,}/.test(text))
      reason = 'it looks like spam';
    else if (process.env.ANTHROPIC_API_KEY) {
      try {
        const v = await ask(
          'You moderate a forum about the Paxsy programming language. Reply ALLOW, or BLOCK followed by a short reason. Block spam, advertising, abuse, harassment and malicious links.',
          text,
        );
        if (/^BLOCK/i.test(v)) reason = v.replace(/^BLOCK:?\s*/i, '').slice(0, 160) || 'it breaks the rules';
      } catch (e) {
        console.error(e);
      }
    }
    reason ? res.status(422).json({ error: `Not published: ${reason}.` }) : next();
  });
  app.post('/api/search', limit(30), csrf, async (req, res) => {
    const query = clean(req.body.query, 300),
      key = process.env.ANTHROPIC_API_KEY && aiBudget(req) ? process.env.ANTHROPIC_API_KEY : '';
    let terms = query;
    if (key) {
      try {
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          signal: AbortSignal.timeout(15000),
          headers: {
            'content-type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: process.env.AI_MODEL || 'claude-sonnet-5-5',
            max_tokens: 2000,
            system:
              'Turn a search query about the Paxsy programming language into up to 12 English keywords and Paxsy terms. Reply with the keywords only.',
            messages: [{ role: 'user', content: query }],
          }),
        });
        const d = await r.json();
        if (r.ok)
          terms +=
            ' ' +
            d.content
              .filter((b) => b.type === 'text')
              .map((b) => b.text)
              .join(' ');
      } catch (e) {
        console.error(e);
      }
    }
    const words = [...new Set(terms.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) || [])];
    const score = (t) => words.filter((w) => t.toLowerCase().includes(w)).length;
    const rank = (list, text) =>
      list
        .map((x) => [score(text(x)), x])
        .filter((x) => x[0])
        .sort((a, b) => b[0] - a[0])
        .map((x) => x[1]);
    const posts = await db
      .prepare(
        "SELECT q.id,q.title,q.body,(SELECT GROUP_CONCAT(r.body SEPARATOR ' ') FROM posts r WHERE r.root_id=q.id AND r.deleted_at IS NULL) AS replies FROM posts q WHERE q.kind='question' AND q.deleted_at IS NULL",
      )
      .all();
    res.json({
      ids: rank(posts, (p) => `${p.title} ${p.body} ${p.replies || ''}`).map((p) => p.id),
      docs: rank(sections, (x) => x.text)
        .slice(0, 4)
        .map((x) => ({
          file: x.file,
          url: 'https://docs.paxsy.org/' + require('./pages').SLUGS[x.file],
          title: x.text.split('\n')[0].replace(/[#`*]/g, '').trim(),
          snippet: x.text
            .split('\n')
            .slice(1)
            .join(' ')
            .replace(/[#`*|>]/g, '')
            .trim()
            .slice(0, 180),
        })),
    });
  });
};
