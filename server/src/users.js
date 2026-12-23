'use strict';
const crypto=require('node:crypto');
const {db}=require('./db');
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const clean = (value, max) => String(value ?? '').replace(/\0/g, '').trim().slice(0, max);
const getUser = id => db.prepare('SELECT id, display_name AS displayName, role, created_at AS createdAt, banned_until AS bannedUntil, muted_until AS mutedUntil FROM users WHERE id=? AND deleted_at IS NULL').get(id);
const publicUser = id => {
  const user = getUser(id); if (!user) return null;
  const score = db.prepare('SELECT COALESCE(SUM(value),0) AS score FROM ratings WHERE target_user_id=?').get(id).score;
  return { id:user.id, displayName:user.displayName, role:user.role, score, createdAt:user.createdAt, restricted:!isActive(user), restrictionReason:user.bannedUntil&&Date.parse(user.bannedUntil)>Date.now()?'banned':user.mutedUntil&&Date.parse(user.mutedUntil)>Date.now()?'muted':null };
};
const isActive = user => user && (!user.bannedUntil || Date.parse(user.bannedUntil) <= Date.now()) && (!user.mutedUntil || Date.parse(user.mutedUntil) <= Date.now());
const requireAuth = (req,res,next) => { if (!req.user) return res.status(401).json({error:'Sign in to continue.'}); const user=getUser(req.user.id); if(!user)return res.status(401).json({error:'Account is unavailable.'}); req.currentUser=user; next(); };
const requireActive = (req,res,next) => { const u=req.currentUser || getUser(req.user?.id); if(!isActive(u))return res.status(403).json({error:u?.bannedUntil&&Date.parse(u.bannedUntil)>Date.now()?'This account is suspended.':'This account is muted.'}); req.currentUser=u; next(); };
const requireModerator = (req,res,next) => { if(!req.currentUser || !['moderator','admin'].includes(req.currentUser.role))return res.status(403).json({error:'Moderator privileges are required.'}); if(!isActive(req.currentUser))return res.status(403).json({error:'Your account is currently restricted.'}); next(); };
const requireAdmin = (req,res,next) => { if(req.currentUser?.role!=='admin')return res.status(403).json({error:'Administrator privileges are required.'}); if(!isActive(req.currentUser))return res.status(403).json({error:'Your account is currently restricted.'}); next(); };

module.exports={now,uid,clean,getUser,publicUser,requireAuth,requireActive,requireModerator,requireAdmin};
