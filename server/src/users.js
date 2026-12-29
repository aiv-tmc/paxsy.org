'use strict';
// User lookup helpers and access-control middleware.
const crypto = require('node:crypto');
const { db } = require('./db');
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const clean = (value, max) =>
  String(value ?? '')
    .replace(/\0/g, '')
    .trim()
    .slice(0, max);
const getUser = async (id) =>
  db
    .prepare(
      'SELECT id, display_name AS displayName, role, created_at AS createdAt, banned_until AS bannedUntil, muted_until AS mutedUntil FROM users WHERE id=? AND deleted_at IS NULL',
    )
    .get(id);
const publicUser = async (id) => {
  const user = await getUser(id);
  if (!user) return null;
  const score = (
    await db.prepare('SELECT COALESCE(SUM(value),0) AS score FROM ratings WHERE target_user_id=?').get(id)
  ).score;
  return {
    id: user.id,
    displayName: user.displayName,
    role: user.role,
    score,
    createdAt: user.createdAt,
    restricted: !isActive(user),
    restrictionReason:
      user.bannedUntil && Date.parse(user.bannedUntil) > Date.now()
        ? 'banned'
        : user.mutedUntil && Date.parse(user.mutedUntil) > Date.now()
          ? 'muted'
          : null,
  };
};
const isActive = (user) =>
  user &&
  (!user.bannedUntil || Date.parse(user.bannedUntil) <= Date.now()) &&
  (!user.mutedUntil || Date.parse(user.mutedUntil) <= Date.now());
const requireAuth = async (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
  const user = await getUser(req.user.id);
  if (!user) return res.status(401).json({ error: 'Account is unavailable.' });
  req.currentUser = user;
  next();
};
const requireActive = async (req, res, next) => {
  const u = req.currentUser || (await getUser(req.user?.id));
  if (!isActive(u))
    return res.status(403).json({
      error:
        u?.bannedUntil && Date.parse(u.bannedUntil) > Date.now()
          ? 'This account is suspended.'
          : 'This account is muted.',
    });
  req.currentUser = u;
  next();
};
const requireModerator = async (req, res, next) => {
  if (!req.currentUser || !['moderator', 'admin'].includes(req.currentUser.role))
    return res.status(403).json({ error: 'Moderator privileges are required.' });
  if (!isActive(req.currentUser))
    return res.status(403).json({ error: 'Your account is currently restricted.' });
  next();
};
const requireAdmin = async (req, res, next) => {
  if (req.currentUser?.role !== 'admin')
    return res.status(403).json({ error: 'Administrator privileges are required.' });
  if (!isActive(req.currentUser))
    return res.status(403).json({ error: 'Your account is currently restricted.' });
  next();
};
module.exports = {
  now,
  uid,
  clean,
  getUser,
  publicUser,
  requireAuth,
  requireActive,
  requireModerator,
  requireAdmin,
};
