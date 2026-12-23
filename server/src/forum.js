'use strict';
const { db } = require('./db');
const { now, uid, clean, getUser, requireAuth, requireActive, requireModerator } = require('./users');
const { csrfSync } = require('csrf-sync');
const { csrfSynchronisedProtection: csrf } = csrfSync({ getTokenFromRequest: r => r.headers['x-csrf-token'] });
try { db.exec('ALTER TABLE posts ADD COLUMN edited_at TEXT'); } catch {}
try { db.exec('ALTER TABLE posts ADD COLUMN root_id TEXT'); } catch {}
db.exec("UPDATE posts SET root_id=parent_id WHERE kind='reply' AND root_id IS NULL");
db.exec('CREATE TABLE IF NOT EXISTS reports (post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id TEXT NOT NULL, PRIMARY KEY(post_id,user_id))');
try { db.exec('ALTER TABLE reports ADD COLUMN message TEXT'); } catch {}
const { rateLimit } = require('express-rate-limit');
const ask = require('./ai');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { uploadDir } = require('./db');
try { db.exec('ALTER TABLE posts ADD COLUMN images TEXT'); } catch {}
db.exec('CREATE TABLE IF NOT EXISTS uploads (file TEXT PRIMARY KEY, user_id TEXT NOT NULL, size INTEGER NOT NULL, post_id TEXT, created_at TEXT NOT NULL)');
// Only these formats are accepted, and they are recognised by their first bytes, never by the name or header the browser sends.
const KINDS = [
  { ext: 'png', mime: 'image/png', test: b => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a },
  { ext: 'jpg', mime: 'image/jpeg', test: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', mime: 'image/gif', test: b => b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8' },
  { ext: 'webp', mime: 'image/webp', test: b => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' }
];
const FILE = /^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/;
const parseImages = s => { try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const fail = (status, message) => Object.assign(new Error(message), { status });
// Checks that every image belongs to the author and is not used by another post. undefined means "not sent".
function pickImages(list, userId, postId) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list) || list.length > 10 || new Set(list).size !== list.length) throw fail(400, 'A post can have up to 10 different images.');
  for (const file of list) {
    const u = FILE.test(String(file)) && db.prepare('SELECT user_id, post_id FROM uploads WHERE file=?').get(file);
    if (!u || u.user_id !== userId || (u.post_id && u.post_id !== postId)) throw fail(400, 'One of the images is not available. Upload it again.');
  }
  return list.map(String);
}
function attach(postId, files, previous = []) {
  for (const file of files) db.prepare('UPDATE uploads SET post_id=? WHERE file=?').run(postId, file);
  for (const file of previous.filter(x => !files.includes(x))) { db.prepare('DELETE FROM uploads WHERE file=?').run(file); fs.promises.unlink(path.join(uploadDir, file)).catch(() => {}); }
}
// Uploads that never became part of a post are removed after a day.
function sweep() {
  const cutoff = new Date(Date.now() - 864e5).toISOString();
  for (const { file } of db.prepare('SELECT file FROM uploads WHERE post_id IS NULL AND created_at < ?').all(cutoff)) {
    db.prepare('DELETE FROM uploads WHERE file=?').run(file); fs.promises.unlink(path.join(uploadDir, file)).catch(() => {});
  }
}
db.exec(`CREATE INDEX IF NOT EXISTS posts_root_created ON posts(root_id, created_at);
  CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id);
  CREATE INDEX IF NOT EXISTS posts_feed ON posts(kind, deleted_at, created_at);
  CREATE INDEX IF NOT EXISTS uploads_user ON uploads(user_id, post_id);`);
sweep(); setInterval(sweep, 36e5).unref();
// Trust level 1-5. Everyone starts at 3. Stars move with: the sign and size of the karma on the author's
// posts and comments (how many people voted, and how positive the votes are), the discussion other people
// start under the author's posts, and the reports and moderator removals the author has received.
function trust(id) {
  const one = sql => db.prepare(sql).get(id, id);
  const v = one('SELECT COUNT(*) AS n, COALESCE(SUM(v.value=1),0) AS up FROM post_votes v JOIN posts p ON p.id=v.post_id WHERE p.author_id=? AND v.user_id<>?');
  const talk = one("SELECT COUNT(*) AS n FROM posts c JOIN posts q ON q.id=c.root_id WHERE q.author_id=? AND c.author_id<>? AND c.deleted_at IS NULL").n;
  const reports = one('SELECT COUNT(*) AS n FROM reports r JOIN posts p ON p.id=r.post_id WHERE p.author_id=? AND r.user_id<>?').n;
  const removed = db.prepare('SELECT COUNT(*) AS n FROM posts WHERE author_id=? AND deleted_by IS NOT NULL AND deleted_by<>author_id').get(id).n;
  const share = (v.up + 1) / (v.n + 2), sure = v.n / (v.n + 10);            // smoothed share of upvotes, confidence in it
  const mood = (share - 0.5) * 2 * sure * 1.5;                              // -1.5 .. +1.5: how positive the karma is
  const volume = Math.min(0.5, 0.25 * Math.log10(1 + v.n)) * (share >= 0.5 ? 1 : -1);
  const buzz = Math.min(0.5, 0.3 * Math.log10(1 + talk));                  // other people's comments under the author's posts
  const penalty = Math.min(2, 0.35 * reports + 0.5 * removed);
  return Math.max(1, Math.min(5, Math.round(3 + mood + volume + buzz - penalty)));
}
// Trust levels are cached for a minute, so a busy feed does not recalculate them for every visitor.
const trustCache = new Map();
const memo = () => id => {
  const hit = trustCache.get(id);
  if (hit && Date.now() - hit.at < 60000) return hit.v;
  const v = trust(id); trustCache.set(id, { v, at: Date.now() });
  if (trustCache.size > 2000) trustCache.clear();
  return v;
};
db.exec('CREATE TABLE IF NOT EXISTS post_votes (post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, value INTEGER NOT NULL CHECK(value IN (-1,1)), PRIMARY KEY(post_id,user_id))');
const audit = (actor, target, action, reason) => db.prepare('INSERT INTO moderation_audit(actor_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?)').run(actor, target, action, clean(reason, 500), now());
const isMod = u => ['moderator', 'admin'].includes(u.role);
const canMod = (a, t) => a.id !== t.id && (a.role === 'admin' || (a.role === 'moderator' && t.role === 'member'));
const COLS = `p.id, p.author_id AS authorId, u.display_name AS authorName, p.title, p.body, p.created_at AS createdAt, p.edited_at AS editedAt, p.images,
  COALESCE((SELECT SUM(value) FROM post_votes v WHERE v.post_id=p.id),0) AS score,
  COALESCE((SELECT value FROM post_votes v WHERE v.post_id=p.id AND v.user_id=@me),0) AS myVote`;
const FROM = 'FROM posts p JOIN users u ON u.id=p.author_id';
const live = 'p.deleted_at IS NULL AND u.deleted_at IS NULL';
const replies = 'SELECT 1 FROM posts r WHERE r.root_id=p.id AND r.deleted_at IS NULL';

module.exports = app => {
  app.get('/api/posts', (req, res) => {
    const view = clean(req.query.view, 12), top = clean(req.query.sort, 8) === 'top', me = req.user?.id || '';
    const extra = { open: `AND NOT EXISTS (${replies})`, answered: `AND EXISTS (${replies})`, mine: 'AND p.author_id=@me' }[view] || '';
    const rows = db.prepare(`SELECT ${COLS}, (SELECT COUNT(*) FROM posts r WHERE r.root_id=p.id AND r.deleted_at IS NULL) AS comments ${FROM}
      WHERE p.kind='question' AND ${live} ${extra} ORDER BY ${top ? 'score DESC,' : ''} p.created_at DESC LIMIT 100`).all({ me });
    const stars = memo();
    res.json({ posts: rows.map(({ body, images, ...r }) => ({ ...r, images: parseImages(images), stars: stars(r.authorId), snippet: body.slice(0, 360) })) });
  });
  app.get('/api/posts/:id', (req, res) => {
    const me = req.user?.id || '', id = req.params.id;
    const post = db.prepare(`SELECT ${COLS} ${FROM} WHERE p.id=@id AND p.kind='question' AND ${live}`).get({ id, me });
    if (!post) return res.status(404).json({ error: 'This post does not exist or was removed.' });
    const stars = memo(), flat = db.prepare(`SELECT ${COLS}, p.parent_id AS parentId, p.deleted_at IS NOT NULL AS removed FROM posts p JOIN users u ON u.id=p.author_id WHERE p.root_id=@id AND u.deleted_at IS NULL ORDER BY p.created_at ASC`).all({ id, me });
    const comments = flat.map(c => c.removed ? { id: c.id, parentId: c.parentId, createdAt: c.createdAt, removed: true, score: 0 } : { ...c, images: [], stars: stars(c.authorId) });
    res.json({ post: { ...post, images: parseImages(post.images), stars: stars(post.authorId) }, comments });
  });
  app.post('/api/uploads', rateLimit({ windowMs: 3600000, limit: 40 }), requireAuth, requireActive, csrf, express.raw({ type: KINDS.map(k => k.mime), limit: '5mb' }), async (req, res) => {
    const buf = req.body, me = req.currentUser;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(415).json({ error: 'Send a PNG, JPEG, GIF or WebP image up to 5 MB.' });
    const kind = KINDS.find(k => k.test(buf));
    if (!kind) return res.status(415).json({ error: 'Only PNG, JPEG, GIF and WebP images are allowed.' });
    if (db.prepare('SELECT COUNT(*) AS n FROM uploads WHERE user_id=? AND post_id IS NULL').get(me.id).n >= 20) return res.status(429).json({ error: 'Too many images are waiting for a post. Publish or remove some first.' });
    if (process.env.ANTHROPIC_API_KEY) {
      try {
        const v = await ask('You check images posted on a forum about the Paxsy programming language. Reply SAFE, or UNSAFE followed by one short reason. UNSAFE means sexual content, graphic violence or gore, hate symbols, or private personal data such as identity documents, cards or passwords. Screenshots of code, terminals and editors, diagrams and ordinary photos are SAFE.',
          [{ type: 'image', source: { type: 'base64', media_type: kind.mime, data: buf.toString('base64') } }, { type: 'text', text: 'Check this image.' }]);
        if (/^UNSAFE/i.test(v)) return res.status(422).json({ error: `This image cannot be posted: ${v.replace(/^UNSAFE:?\s*/i, '').slice(0, 160) || 'it breaks the rules'}` });
      } catch (e) { console.error(e); }
    }
    const file = `${uid()}.${kind.ext}`;
    fs.writeFileSync(path.join(uploadDir, file), buf, { flag: 'wx' });
    db.prepare('INSERT INTO uploads(file,user_id,size,created_at) VALUES(?,?,?,?)').run(file, me.id, buf.length, now());
    res.status(201).json({ file, url: `/uploads/${file}` });
  });
  app.post('/api/posts', requireAuth, requireActive, csrf, (req, res) => {
    const title = clean(req.body.title, 160), body = clean(req.body.body, 12000);
    if (title.length < 8 || body.length < 20) return res.status(400).json({ error: 'A post needs a title (at least 8 characters) and details (at least 20 characters).' });
    let images; try { images = pickImages(req.body.images ?? [], req.currentUser.id, null); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    const id = uid();
    db.transaction(() => {
      db.prepare("INSERT INTO posts(id,author_id,kind,title,body,images,created_at) VALUES(?,?,'question',?,?,?,?)").run(id, req.currentUser.id, title, body, JSON.stringify(images), now());
      attach(id, images);
    })();
    res.status(201).json({ id });
  });
  app.post('/api/posts/:id/comments', requireAuth, requireActive, csrf, (req, res) => {
    const root = db.prepare("SELECT id FROM posts WHERE id=? AND kind='question' AND deleted_at IS NULL").get(req.params.id);
    const body = clean(req.body.body, 12000), parentId = req.body.parentId ? String(req.body.parentId) : root?.id;
    if (!root) return res.status(404).json({ error: 'This post does not exist.' });
    if (body.length < 2) return res.status(400).json({ error: 'A comment needs at least 2 characters.' });
    if (parentId !== root.id && !db.prepare("SELECT 1 FROM posts WHERE id=? AND root_id=? AND deleted_at IS NULL").get(parentId, root.id)) return res.status(400).json({ error: 'The comment you reply to no longer exists.' });
    const id = uid();
    db.prepare("INSERT INTO posts(id,author_id,kind,parent_id,root_id,body,created_at) VALUES(?,?,'reply',?,?,?,?)").run(id, req.currentUser.id, parentId, root.id, body, now());
    res.status(201).json({ id });
  });
  app.patch('/api/posts/:id', requireAuth, requireActive, csrf, (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id=? AND deleted_at IS NULL').get(req.params.id);
    if (!post || post.author_id !== req.currentUser.id) return res.status(403).json({ error: 'You can only edit your own posts.' });
    const body = clean(req.body.body, 12000), title = post.kind === 'question' ? clean(req.body.title, 160) : null;
    if (body.length < 2 || (post.kind === 'question' && (title.length < 8 || body.length < 20))) return res.status(400).json({ error: 'The post is too short.' });
    let images; try { images = post.kind === 'question' ? pickImages(req.body.images, post.author_id, post.id) : undefined; } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    db.transaction(() => {
      db.prepare('UPDATE posts SET body=?, title=COALESCE(?,title), edited_at=?, images=COALESCE(?,images) WHERE id=?').run(body, title, now(), images ? JSON.stringify(images) : null, post.id);
      if (images) attach(post.id, images, parseImages(post.images));
    })();
    res.json({ ok: true });
  });
  app.delete('/api/posts/:id', requireAuth, csrf, (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id=? AND deleted_at IS NULL').get(req.params.id), me = req.currentUser;
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    if (post.kind === 'reply' && post.author_id === me.id) return res.status(403).json({ error: 'Comments cannot be deleted. File a report on your own comment instead.' });
    if (post.author_id !== me.id) {
      const owner = getUser(post.author_id);
      if (!isMod(me) || (owner && !canMod(me, owner))) return res.status(403).json({ error: 'You cannot remove this post.' });
      audit(me.id, post.author_id, 'remove post', req.body?.reason || 'Removed by a moderator');
    }
    db.prepare('UPDATE posts SET deleted_at=?, deleted_by=? WHERE id=?').run(now(), me.id, post.id);
    res.json({ ok: true });
  });
  app.post('/api/posts/:id/vote', requireAuth, requireActive, csrf, (req, res) => {
    const post = db.prepare('SELECT author_id FROM posts WHERE id=? AND deleted_at IS NULL').get(req.params.id), value = Number(req.body.value);
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    if (![-1, 0, 1].includes(value)) return res.status(400).json({ error: 'Invalid vote.' });
    if (post.author_id === req.currentUser.id) return res.status(400).json({ error: 'You cannot vote on your own post.' });
    if (value === 0) db.prepare('DELETE FROM post_votes WHERE post_id=? AND user_id=?').run(req.params.id, req.currentUser.id);
    else db.prepare('INSERT INTO post_votes VALUES(?,?,?) ON CONFLICT(post_id,user_id) DO UPDATE SET value=excluded.value').run(req.params.id, req.currentUser.id, value);
    res.json({ score: db.prepare('SELECT COALESCE(SUM(value),0) AS s FROM post_votes WHERE post_id=?').get(req.params.id).s, myVote: value });
  });
  app.post('/api/posts/:id/report', rateLimit({ windowMs: 3600000, limit: 6 }), requireAuth, requireActive, csrf, async (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id=? AND deleted_at IS NULL').get(req.params.id), me = req.currentUser;
    const message = clean(req.body.message, 1000);
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    if (message.length < 60 || message.split(/\s+/).length < 10) return res.status(400).json({ error: 'Explain in at least 10 words which rule this breaks and why.' });
    if (process.env.ANTHROPIC_API_KEY) {
      try {
        const v = await ask('You screen reports on a forum about the Paxsy programming language. A report is VALID only when it names a specific rule that the post breaks (spam, abuse, harassment, malicious link, off-topic, plagiarism, private data) and explains why, in good faith. A request from the author to remove their own post is VALID when it gives a real reason. Reply VALID, or INVALID followed by one short reason.', `Post:\n${post.title || ''}\n${post.body}\n\nReport:\n${message}`);
        if (/^INVALID/i.test(v)) return res.status(422).json({ error: `Report not sent: ${v.replace(/^INVALID:?\s*/i, '').slice(0, 200) || 'it is not specific enough'}` });
      } catch (e) { console.error(e); }
    }
    db.prepare('INSERT OR REPLACE INTO reports(post_id,user_id,message) VALUES(?,?,?)').run(post.id, me.id, message);
    const self = post.author_id === me.id, hidden = self || db.prepare('SELECT COUNT(*) AS n FROM reports WHERE post_id=?').get(post.id).n >= 3;
    if (hidden) db.prepare('UPDATE posts SET deleted_at=? WHERE id=?').run(now(), post.id);
    res.json({ ok: true, hidden });
  });
  app.get('/api/mod/reports', requireAuth, requireModerator, (req, res) => {
    res.json({ items: db.prepare(`SELECT p.id, p.kind, COALESCE(p.root_id,p.id) AS postId, p.author_id AS authorId, u.display_name AS authorName, p.title, substr(p.body,1,300) AS snippet, p.created_at AS createdAt,
      p.deleted_at IS NOT NULL AS hidden, (SELECT COUNT(*) FROM reports r WHERE r.post_id=p.id) AS reports, (SELECT group_concat(message, char(10)) FROM reports r WHERE r.post_id=p.id AND message IS NOT NULL) AS messages ${FROM}
      WHERE EXISTS (SELECT 1 FROM reports r WHERE r.post_id=p.id) ORDER BY reports DESC, p.created_at DESC LIMIT 100`).all() });
  });
  app.post('/api/mod/posts/:id/dismiss', requireAuth, requireModerator, csrf, (req, res) => {
    const post = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    db.transaction(() => {
      db.prepare('DELETE FROM reports WHERE post_id=?').run(post.id);
      if (post.deleted_at && !post.deleted_by) db.prepare('UPDATE posts SET deleted_at=NULL WHERE id=?').run(post.id);
      audit(req.currentUser.id, post.author_id, 'dismiss reports', 'Reports reviewed, no violation');
    })();
    res.json({ ok: true });
  });
  app.get('/api/mod/users', requireAuth, requireModerator, (req, res) => {
    const q = '%' + clean(req.query.q, 40).replace(/[%_]/g, '') + '%';
    res.json({ users: db.prepare('SELECT id, display_name AS displayName, role, muted_until AS mutedUntil, banned_until AS bannedUntil FROM users WHERE deleted_at IS NULL AND display_name LIKE ? ORDER BY created_at DESC LIMIT 30').all(q) });
  });
};
