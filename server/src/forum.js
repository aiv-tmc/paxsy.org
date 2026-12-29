'use strict';
// Community API: posts, comments, votes, reports and image uploads.

const { db, uploadDir } = require('./db');
const { now, uid, clean, getUser, requireAuth, requireActive, requireModerator } = require('./users');
const { csrfSync } = require('csrf-sync');
const { csrfSynchronisedProtection: csrf } = csrfSync({
  getTokenFromRequest: (req) => req.headers['x-csrf-token'],
});
const { rateLimit } = require('express-rate-limit');
const ask = require('./ai');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');

const KINDS = [
  {
    ext: 'png',
    mime: 'image/png',
    test: (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a,
  },
  {
    ext: 'jpg',
    mime: 'image/jpeg',
    test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  { ext: 'gif', mime: 'image/gif', test: (b) => b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8' },
  {
    ext: 'webp',
    mime: 'image/webp',
    test: (b) =>
      b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  },
];
const FILE = /^[0-9a-f-]{36}\.(png|jpg|gif|webp)$/;
const parseImages = (value) => {
  try {
    const list = JSON.parse(value || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
const fail = (status, message) => Object.assign(new Error(message), { status });
const markdownImageFiles = (body) =>
  [
    ...String(body).matchAll(
      /!\[[^\]]*\]\(\s*(\/uploads\/[0-9a-f-]{36}\.(?:png|jpg|gif|webp))(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^)]*\)))?\s*\)/gi,
    ),
  ].map((match) => match[1].slice('/uploads/'.length));
const validateMarkdownImages = (body, files) => {
  if (markdownImageFiles(body).some((file) => !files.includes(file)))
    throw fail(400, 'Every Markdown image must be uploaded by your account and attached to this post.');
};
const audit = (actor, target, action, reason) =>
  db
    .prepare('INSERT INTO moderation_audit(actor_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?)')
    .run(actor, target, action, clean(reason, 500), now());
const isMod = (user) => ['moderator', 'admin'].includes(user.role);
const canMod = (actor, target) =>
  actor.id !== target.id &&
  (actor.role === 'admin' || (actor.role === 'moderator' && target.role === 'member'));

async function pickImages(list, userId, postId) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list) || list.length > 10 || new Set(list).size !== list.length)
    throw fail(400, 'A post can have up to 10 different images.');
  for (const file of list) {
    const upload = FILE.test(String(file))
      ? await db.prepare('SELECT user_id, post_id FROM uploads WHERE file=?').get(String(file))
      : null;
    if (!upload || upload.user_id !== userId || (upload.post_id && upload.post_id !== postId))
      throw fail(400, 'One of the images is not available. Upload it again.');
  }
  return list.map(String);
}
async function attach(postId, files, previous = []) {
  for (const file of files) await db.prepare('UPDATE uploads SET post_id=? WHERE file=?').run(postId, file);
  const removed = previous.filter((file) => !files.includes(file));
  for (const file of removed) await db.prepare('DELETE FROM uploads WHERE file=?').run(file);
  return removed;
}
async function sweep() {
  const cutoff = new Date(Date.now() - 864e5).toISOString();
  const stale = await db
    .prepare('SELECT file FROM uploads WHERE post_id IS NULL AND created_at < ?')
    .all(cutoff);
  for (const { file } of stale) {
    await db.prepare('DELETE FROM uploads WHERE file=?').run(file);
    fs.promises.unlink(path.join(uploadDir, file)).catch(() => {});
  }
}

async function trust(id) {
  const v = await db
    .prepare(
      'SELECT COUNT(*) AS n, COALESCE(SUM(v.value=1),0) AS up FROM post_votes v JOIN posts p ON p.id=v.post_id WHERE p.author_id=? AND v.user_id<>?',
    )
    .get(id, id);
  const talk = Number(
    (
      await db
        .prepare(
          'SELECT COUNT(*) AS n FROM posts c JOIN posts q ON q.id=c.root_id WHERE q.author_id=? AND c.author_id<>? AND c.deleted_at IS NULL',
        )
        .get(id, id)
    ).n,
  );
  const reports = Number(
    (
      await db
        .prepare(
          'SELECT COUNT(*) AS n FROM reports r JOIN posts p ON p.id=r.post_id WHERE p.author_id=? AND r.user_id<>?',
        )
        .get(id, id)
    ).n,
  );
  const removed = Number(
    (
      await db
        .prepare(
          'SELECT COUNT(*) AS n FROM posts WHERE author_id=? AND deleted_by IS NOT NULL AND deleted_by<>author_id',
        )
        .get(id)
    ).n,
  );
  const count = Number(v.n),
    up = Number(v.up);
  const share = (up + 1) / (count + 2),
    sure = count / (count + 10);
  const mood = (share - 0.5) * 2 * sure * 1.5;
  const volume = Math.min(0.5, 0.25 * Math.log10(1 + count)) * (share >= 0.5 ? 1 : -1);
  const buzz = Math.min(0.5, 0.3 * Math.log10(1 + talk));
  const penalty = Math.min(2, 0.35 * reports + 0.5 * removed);
  return Math.max(1, Math.min(5, Math.round(3 + mood + volume + buzz - penalty)));
}
const trustCache = new Map();
async function stars(id) {
  const hit = trustCache.get(id);
  if (hit && Date.now() - hit.at < 60000) return hit.value;
  const value = await trust(id);
  trustCache.set(id, { value, at: Date.now() });
  if (trustCache.size > 2000) trustCache.clear();
  return value;
}
const COLS = `p.id, p.author_id AS authorId, u.display_name AS authorName, p.title, p.body, p.created_at AS createdAt, p.edited_at AS editedAt, p.images,
  COALESCE((SELECT SUM(value) FROM post_votes v WHERE v.post_id=p.id),0) AS score,
  COALESCE((SELECT value FROM post_votes v WHERE v.post_id=p.id AND v.user_id=:me),0) AS myVote`;
const FROM = 'FROM posts p JOIN users u ON u.id=p.author_id';
const live = 'p.deleted_at IS NULL AND u.deleted_at IS NULL';
const replies = 'SELECT 1 FROM posts r WHERE r.root_id=p.id AND r.deleted_at IS NULL';

module.exports = (app) => {
  app.get('/api/posts', async (req, res) => {
    const view = clean(req.query.view, 12),
      top = clean(req.query.sort, 8) === 'top',
      me = req.user?.id || '';
    const extra =
      {
        open: `AND NOT EXISTS (${replies})`,
        answered: `AND EXISTS (${replies})`,
        mine: 'AND p.author_id=:me',
      }[view] || '';
    const rows = await db
      .prepare(
        `SELECT ${COLS}, (SELECT COUNT(*) FROM posts r WHERE r.root_id=p.id AND r.deleted_at IS NULL) AS comments ${FROM}
      WHERE p.kind='question' AND ${live} ${extra} ORDER BY ${top ? 'score DESC,' : ''} p.created_at DESC LIMIT 100`,
      )
      .all({ me });
    const posts = await Promise.all(
      rows.map(async ({ body, images, ...row }) => ({
        ...row,
        images: parseImages(images),
        stars: await stars(row.authorId),
        snippet: body.slice(0, 360),
      })),
    );
    res.json({ posts });
  });

  app.get('/api/posts/:id', async (req, res) => {
    const me = req.user?.id || '',
      id = req.params.id;
    const post = await db
      .prepare(`SELECT ${COLS} ${FROM} WHERE p.id=:id AND p.kind='question' AND ${live}`)
      .get({ id, me });
    if (!post) return res.status(404).json({ error: 'This post does not exist or was removed.' });
    const flat = await db
      .prepare(
        `SELECT ${COLS}, p.parent_id AS parentId, p.deleted_at IS NOT NULL AS removed FROM posts p JOIN users u ON u.id=p.author_id WHERE p.root_id=:id AND u.deleted_at IS NULL ORDER BY p.created_at ASC`,
      )
      .all({ id, me });
    const comments = await Promise.all(
      flat.map(async (comment) =>
        comment.removed
          ? {
              id: comment.id,
              parentId: comment.parentId,
              createdAt: comment.createdAt,
              removed: true,
              score: 0,
            }
          : { ...comment, images: [], stars: await stars(comment.authorId) },
      ),
    );
    res.json({
      post: { ...post, images: parseImages(post.images), stars: await stars(post.authorId) },
      comments,
    });
  });

  app.post(
    '/api/uploads',
    rateLimit({ windowMs: 3600000, limit: 40 }),
    requireAuth,
    requireActive,
    csrf,
    express.raw({ type: KINDS.map((kind) => kind.mime), limit: '5mb' }),
    async (req, res) => {
      const buf = req.body,
        me = req.currentUser;
      if (!Buffer.isBuffer(buf) || !buf.length)
        return res.status(415).json({ error: 'Send a PNG, JPEG, GIF or WebP image up to 5 MB.' });
      const kind = KINDS.find((candidate) => candidate.test(buf));
      if (!kind) return res.status(415).json({ error: 'Only PNG, JPEG, GIF and WebP images are allowed.' });
      const waiting = await db
        .prepare('SELECT COUNT(*) AS n FROM uploads WHERE user_id=? AND post_id IS NULL')
        .get(me.id);
      if (Number(waiting.n) >= 20)
        return res
          .status(429)
          .json({ error: 'Too many images are waiting for a post. Publish or remove some first.' });
      if (process.env.ANTHROPIC_API_KEY) {
        try {
          const result = await ask(
            'You check images posted on a forum about the Paxsy programming language. Reply SAFE, or UNSAFE followed by one short reason. UNSAFE means sexual content, graphic violence or gore, hate symbols, or private personal data such as identity documents, cards or passwords. Screenshots of code, terminals and editors, diagrams and ordinary photos are SAFE.',
            [
              {
                type: 'image',
                source: { type: 'base64', media_type: kind.mime, data: buf.toString('base64') },
              },
              { type: 'text', text: 'Check this image.' },
            ],
          );
          if (/^UNSAFE/i.test(result))
            return res.status(422).json({
              error: `This image cannot be posted: ${result.replace(/^UNSAFE:?\s*/i, '').slice(0, 160) || 'it breaks the rules'}`,
            });
        } catch (error) {
          console.error('Image moderation unavailable:', error);
        }
      }
      const file = `${uid()}.${kind.ext}`;
      await fs.promises.writeFile(path.join(uploadDir, file), buf, { flag: 'wx' });
      try {
        await db
          .prepare('INSERT INTO uploads(file,user_id,size,created_at) VALUES(?,?,?,?)')
          .run(file, me.id, buf.length, now());
      } catch (error) {
        await fs.promises.unlink(path.join(uploadDir, file)).catch(() => {});
        throw error;
      }
      res.status(201).json({ file, url: `/uploads/${file}` });
    },
  );

  app.post('/api/posts', requireAuth, requireActive, csrf, async (req, res) => {
    const title = clean(req.body.title, 160),
      body = clean(req.body.body, 12000);
    if (title.length < 8 || body.length < 20)
      return res.status(400).json({
        error: 'A post needs a title (at least 8 characters) and details (at least 20 characters).',
      });
    let images;
    try {
      images = await pickImages(req.body.images ?? [], req.currentUser.id, null);
      validateMarkdownImages(body, images);
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    const id = uid();
    await db.transaction(async () => {
      await db
        .prepare(
          "INSERT INTO posts(id,author_id,kind,title,body,images,created_at) VALUES(?,?,'question',?,?,?,?)",
        )
        .run(id, req.currentUser.id, title, body, JSON.stringify(images), now());
      await attach(id, images);
    })();
    res.status(201).json({ id });
  });

  app.post('/api/posts/:id/comments', requireAuth, requireActive, csrf, async (req, res) => {
    const root = await db
      .prepare("SELECT id FROM posts WHERE id=? AND kind='question' AND deleted_at IS NULL")
      .get(req.params.id);
    const body = clean(req.body.body, 12000),
      parentId = req.body.parentId ? String(req.body.parentId) : root?.id;
    if (!root) return res.status(404).json({ error: 'This post does not exist.' });
    if (body.length < 2) return res.status(400).json({ error: 'A comment needs at least 2 characters.' });
    if (
      parentId !== root.id &&
      !(await db
        .prepare('SELECT 1 FROM posts WHERE id=? AND root_id=? AND deleted_at IS NULL')
        .get(parentId, root.id))
    )
      return res.status(400).json({ error: 'The comment you reply to no longer exists.' });
    const id = uid();
    await db
      .prepare(
        "INSERT INTO posts(id,author_id,kind,parent_id,root_id,body,created_at) VALUES(?,?,'reply',?,?,?,?)",
      )
      .run(id, req.currentUser.id, parentId, root.id, body, now());
    res.status(201).json({ id });
  });

  app.patch('/api/posts/:id', requireAuth, requireActive, csrf, async (req, res) => {
    const post = await db.prepare('SELECT * FROM posts WHERE id=? AND deleted_at IS NULL').get(req.params.id);
    if (!post || post.author_id !== req.currentUser.id)
      return res.status(403).json({ error: 'You can only edit your own posts.' });
    const body = clean(req.body.body, 12000),
      title = post.kind === 'question' ? clean(req.body.title, 160) : null;
    if (body.length < 2 || (post.kind === 'question' && (title.length < 8 || body.length < 20)))
      return res.status(400).json({ error: 'The post is too short.' });
    let images;
    try {
      images =
        post.kind === 'question' ? await pickImages(req.body.images, post.author_id, post.id) : undefined;
      if (post.kind === 'question') validateMarkdownImages(body, images || parseImages(post.images));
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    let removedImages = [];
    await db.transaction(async () => {
      await db
        .prepare(
          'UPDATE posts SET body=?, title=COALESCE(?,title), edited_at=?, images=COALESCE(?,images) WHERE id=?',
        )
        .run(body, title, now(), images ? JSON.stringify(images) : null, post.id);
      if (images) removedImages = await attach(post.id, images, parseImages(post.images));
    })();
    for (const file of removedImages) fs.promises.unlink(path.join(uploadDir, file)).catch(() => {});
    res.json({ ok: true });
  });

  app.delete('/api/posts/:id', requireAuth, csrf, async (req, res) => {
    const post = await db.prepare('SELECT * FROM posts WHERE id=? AND deleted_at IS NULL').get(req.params.id),
      me = req.currentUser;
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    if (post.kind === 'reply' && post.author_id === me.id)
      return res
        .status(403)
        .json({ error: 'Comments cannot be deleted. File a report on your own comment instead.' });
    if (post.author_id !== me.id) {
      const owner = await getUser(post.author_id);
      if (!isMod(me) || (owner && !canMod(me, owner)))
        return res.status(403).json({ error: 'You cannot remove this post.' });
      await audit(me.id, post.author_id, 'remove post', req.body?.reason || 'Removed by a moderator');
    }
    await db.prepare('UPDATE posts SET deleted_at=?, deleted_by=? WHERE id=?').run(now(), me.id, post.id);
    res.json({ ok: true });
  });

  app.post('/api/posts/:id/vote', requireAuth, requireActive, csrf, async (req, res) => {
    const post = await db
        .prepare('SELECT author_id FROM posts WHERE id=? AND deleted_at IS NULL')
        .get(req.params.id),
      value = Number(req.body.value);
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    if (![-1, 0, 1].includes(value)) return res.status(400).json({ error: 'Invalid vote.' });
    if (post.author_id === req.currentUser.id)
      return res.status(400).json({ error: 'You cannot vote on your own post.' });
    if (value === 0)
      await db
        .prepare('DELETE FROM post_votes WHERE post_id=? AND user_id=?')
        .run(req.params.id, req.currentUser.id);
    else
      await db
        .prepare(
          'INSERT INTO post_votes(post_id,user_id,value) VALUES(?,?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)',
        )
        .run(req.params.id, req.currentUser.id, value);
    const score = await db
      .prepare('SELECT COALESCE(SUM(value),0) AS s FROM post_votes WHERE post_id=?')
      .get(req.params.id);
    res.json({ score: Number(score.s), myVote: value });
  });

  app.post(
    '/api/posts/:id/report',
    rateLimit({ windowMs: 3600000, limit: 6 }),
    requireAuth,
    requireActive,
    csrf,
    async (req, res) => {
      const post = await db
          .prepare('SELECT * FROM posts WHERE id=? AND deleted_at IS NULL')
          .get(req.params.id),
        me = req.currentUser;
      const message = clean(req.body.message, 1000);
      if (!post) return res.status(404).json({ error: 'This post does not exist.' });
      if (message.length < 60 || message.split(/\s+/).length < 10)
        return res
          .status(400)
          .json({ error: 'Explain in at least 10 words which rule this breaks and why.' });
      if (process.env.ANTHROPIC_API_KEY) {
        try {
          const result = await ask(
            'You screen reports on a forum about the Paxsy programming language. A report is VALID only when it names a specific rule that the post breaks (spam, abuse, harassment, malicious link, off-topic, plagiarism, private data) and explains why, in good faith. A request from the author to remove their own post is VALID when it gives a real reason. Reply VALID, or INVALID followed by one short reason.',
            `Post:\n${post.title || ''}\n${post.body}\n\nReport:\n${message}`,
          );
          if (/^INVALID/i.test(result))
            return res.status(422).json({
              error: `Report not sent: ${result.replace(/^INVALID:?\s*/i, '').slice(0, 200) || 'it is not specific enough'}`,
            });
        } catch (error) {
          console.error('Report moderation unavailable:', error);
        }
      }
      await db
        .prepare(
          'INSERT INTO reports(post_id,user_id,message) VALUES(?,?,?) ON DUPLICATE KEY UPDATE message=VALUES(message)',
        )
        .run(post.id, me.id, message);
      const count = await db.prepare('SELECT COUNT(*) AS n FROM reports WHERE post_id=?').get(post.id);
      const hidden = post.author_id === me.id || Number(count.n) >= 3;
      if (hidden) await db.prepare('UPDATE posts SET deleted_at=? WHERE id=?').run(now(), post.id);
      res.json({ ok: true, hidden });
    },
  );

  app.get('/api/mod/reports', requireAuth, requireModerator, async (req, res) => {
    const items = await db
      .prepare(
        `SELECT p.id, p.kind, COALESCE(p.root_id,p.id) AS postId, p.author_id AS authorId, u.display_name AS authorName, p.title, LEFT(p.body,300) AS snippet, p.created_at AS createdAt,
      p.deleted_at IS NOT NULL AS hidden, (SELECT COUNT(*) FROM reports r WHERE r.post_id=p.id) AS reports,
      (SELECT GROUP_CONCAT(message SEPARATOR '\\n') FROM reports r WHERE r.post_id=p.id AND message IS NOT NULL) AS messages ${FROM}
      WHERE EXISTS (SELECT 1 FROM reports r WHERE r.post_id=p.id) ORDER BY reports DESC, p.created_at DESC LIMIT 100`,
      )
      .all();
    res.json({ items });
  });

  app.post('/api/mod/posts/:id/dismiss', requireAuth, requireModerator, csrf, async (req, res) => {
    const post = await db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id);
    if (!post) return res.status(404).json({ error: 'This post does not exist.' });
    await db.transaction(async () => {
      await db.prepare('DELETE FROM reports WHERE post_id=?').run(post.id);
      if (post.deleted_at && !post.deleted_by)
        await db.prepare('UPDATE posts SET deleted_at=NULL WHERE id=?').run(post.id);
      await audit(req.currentUser.id, post.author_id, 'dismiss reports', 'Reports reviewed, no violation');
    })();
    res.json({ ok: true });
  });

  app.get('/api/mod/users', requireAuth, requireModerator, async (req, res) => {
    const query = '%' + clean(req.query.q, 40).replace(/[%_]/g, '') + '%';
    const users = await db
      .prepare(
        'SELECT id, display_name AS displayName, role, muted_until AS mutedUntil, banned_until AS bannedUntil FROM users WHERE deleted_at IS NULL AND display_name LIKE ? ORDER BY created_at DESC LIMIT 30',
      )
      .all(query);
    res.json({ users });
  });

  sweep().catch((error) => console.error('Upload cleanup failed:', error));
  setInterval(() => sweep().catch((error) => console.error('Upload cleanup failed:', error)), 36e5).unref();
};
