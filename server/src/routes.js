'use strict';
// Sign-in, session, logout and moderation API routes.

const passport = require('passport');
const session = require('express-session');
const { csrfSync } = require('csrf-sync');
const { db } = require('./db');
const { now, clean, getUser, publicUser, requireAuth, requireModerator, requireAdmin } = require('./users');
const { generateToken, csrfSynchronisedProtection } = csrfSync({
  getTokenFromRequest: (req) => req.headers['x-csrf-token'],
});

module.exports = (app, { enabledProviders, SESSION_COOKIE }) => {
  app.get('/api/config', (req, res) => res.json({ providers: enabledProviders }));
  app.get('/api/session', async (req, res) =>
    res.json({
      user: req.user ? await publicUser(req.user.id) : null,
      csrfToken: generateToken(req),
    }),
  );

  const safeNext = (value) =>
    typeof value === 'string' &&
    value.length < 200 &&
    /^\/(?!\/)[\w\-./?=&%]*$/.test(value) &&
    !value.includes('..')
      ? value
      : '/community/';
  app.get('/auth/:provider', (req, res, next) => {
    const provider = req.params.provider;
    if (!enabledProviders.includes(provider)) return res.redirect('/account/?error=provider');
    if (req.query.next) req.session.next = safeNext(String(req.query.next));
    passport.authenticate(provider, { state: true })(req, res, next);
  });

  const oauthCallback = (req, res, next) => {
    const provider = req.params.provider;
    if (!enabledProviders.includes(provider)) return res.redirect('/community/?auth=failed');
    const destination = safeNext(req.session?.next);
    passport.authenticate(provider, { failureRedirect: '/community/?auth=failed' }, (error, user) => {
      if (error) return next(error);
      if (!user) return res.redirect('/community/?auth=failed');
      req.session.regenerate((sessionError) => {
        if (sessionError) return next(sessionError);
        req.logIn(user, (loginError) => {
          if (loginError) return next(loginError);
          res.redirect(destination);
        });
      });
    })(req, res, next);
  };
  app.get('/auth/:provider/callback', oauthCallback);
  app.post('/auth/apple/callback', oauthCallback);

  app.post('/api/logout', csrfSynchronisedProtection, (req, res, next) => {
    req.logout((error) => {
      if (error) return next(error);
      req.session.destroy((sessionError) => {
        if (sessionError) return next(sessionError);
        res.clearCookie(SESSION_COOKIE, { path: '/' }).json({ ok: true });
      });
    });
  });

  const audit = (actor, target, action, reason) =>
    db
      .prepare('INSERT INTO moderation_audit(actor_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?)')
      .run(actor, target, action, clean(reason, 500), now());
  const canModerateTarget = (actor, target) =>
    actor.id !== target.id &&
    (actor.role === 'admin' || (actor.role === 'moderator' && target.role === 'member'));

  app.post(
    '/api/moderation/users/:id',
    requireAuth,
    requireModerator,
    csrfSynchronisedProtection,
    async (req, res) => {
      const target = await getUser(req.params.id);
      if (!target) return res.status(404).json({ error: 'Account not found.' });
      if (!canModerateTarget(req.currentUser, target))
        return res.status(403).json({ error: 'Your role cannot moderate this account.' });
      const action = clean(req.body.action, 20);
      const reason = clean(req.body.reason, 500);
      const hours = Math.min(8760, Math.max(0, Number(req.body.hours ?? 24)));
      if (reason.length < 4) return res.status(400).json({ error: 'Provide a moderation reason.' });
      let column;
      if (action === 'mute') column = 'muted_until';
      else if (action === 'ban') column = 'banned_until';
      else if (action === 'unmute') column = 'muted_until';
      else if (action === 'unban') column = 'banned_until';
      else return res.status(400).json({ error: 'Unsupported moderation action.' });
      const until = action.startsWith('un')
        ? null
        : hours === 0
          ? '9999-12-31T23:59:59.999Z'
          : new Date(Date.now() + hours * 3600000).toISOString();
      await db.transaction(async () => {
        await db.prepare(`UPDATE users SET ${column}=? WHERE id=?`).run(until, target.id);
        await audit(req.currentUser.id, target.id, action, reason);
      })();
      res.json({ ok: true });
    },
  );

  app.get('/api/moderation/audit', requireAuth, requireModerator, async (req, res) => {
    const events = await db
      .prepare(
        `SELECT a.action,a.reason,a.created_at AS createdAt,a.target_id AS targetId,
      actor.display_name AS actorName,target.display_name AS targetName
      FROM moderation_audit a JOIN users actor ON actor.id=a.actor_id
      LEFT JOIN users target ON target.id=a.target_id ORDER BY a.id DESC LIMIT 50`,
      )
      .all();
    res.json({ events });
  });

  app.post(
    '/api/admin/users/:id/role',
    requireAuth,
    requireAdmin,
    csrfSynchronisedProtection,
    async (req, res) => {
      const role = clean(req.body.role, 20);
      if (!['member', 'moderator', 'admin'].includes(role))
        return res.status(400).json({ error: 'Invalid role.' });
      const target = await getUser(req.params.id);
      if (!target) return res.status(404).json({ error: 'Account not found.' });
      await db.transaction(async () => {
        await db.prepare('UPDATE users SET role=? WHERE id=?').run(role, target.id);
        await audit(req.currentUser.id, target.id, 'set_role', `Role changed to ${role}`);
      })();
      res.json({ ok: true });
    },
  );
};
