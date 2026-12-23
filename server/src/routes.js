'use strict';
const passport=require('passport');
const {csrfSync}=require('csrf-sync');
const {db}=require('./db');
const {now,uid,clean,getUser,publicUser,requireAuth,requireActive,requireModerator,requireAdmin}=require('./users');
const {generateToken,csrfSynchronisedProtection}=csrfSync({getTokenFromRequest:req=>req.headers['x-csrf-token']});
module.exports=(app,{enabledProviders,SESSION_COOKIE})=>{
app.get('/api/config',(req,res)=>res.json({providers:enabledProviders}));
app.get('/api/session',(req,res)=>res.json({user:req.user?publicUser(req.user.id):null,csrfToken:generateToken(req)}));
// Where to go after signing in: only addresses on this site, never another domain.
const safeNext=v=>typeof v==='string'&&v.length<200&&/^\/(?!\/)[\w\-./?=&%]*$/.test(v)&&!v.includes('..')?v:'/community/';
app.get('/auth/:provider',(req,res,next)=>{const p=req.params.provider;if(!enabledProviders.includes(p))return res.redirect('/account/?error=provider');if(req.query.next)req.session.next=safeNext(String(req.query.next));passport.authenticate(p,{state:true})(req,res,next);});
const oauthCallback=(req,res,next)=>{const p=req.params.provider;if(!enabledProviders.includes(p))return res.redirect('/account/?error=provider');const dest=safeNext(req.session&&req.session.next);passport.authenticate(p,{failureRedirect:'/community/?auth=failed'},(err,user)=>{if(err)return next(err);if(!user)return res.redirect('/community/?auth=failed');req.session.regenerate(sessionErr=>{if(sessionErr)return next(sessionErr);req.logIn(user,loginErr=>{if(loginErr)return next(loginErr);res.redirect(dest);});});})(req,res,next);};
app.get('/auth/:provider/callback',oauthCallback);
app.post('/auth/apple/callback',oauthCallback);
app.post('/api/logout',csrfSynchronisedProtection,(req,res,next)=>req.logout(err=>{if(err)return next(err);req.session.destroy(()=>res.clearCookie(SESSION_COOKIE,{path:'/'}).json({ok:true}));}));

function audit(actor,target,action,reason){db.prepare('INSERT INTO moderation_audit(actor_id,target_id,action,reason,created_at) VALUES(?,?,?,?,?)').run(actor,target,action,clean(reason,500),now());}
function canModerateTarget(actor,target){if(actor.id===target.id)return false;if(actor.role==='admin')return true;return actor.role==='moderator'&&target.role==='member';}
app.post('/api/moderation/users/:id',requireAuth,requireModerator,csrfSynchronisedProtection,(req,res)=>{
  const target=getUser(req.params.id);if(!target)return res.status(404).json({error:'Account not found.'});if(!canModerateTarget(req.currentUser,target))return res.status(403).json({error:'Your role cannot moderate this account.'});
  const action=clean(req.body.action,20),reason=clean(req.body.reason,500),hours=Math.min(8760,Math.max(0,Number(req.body.hours??24)));if(reason.length<4)return res.status(400).json({error:'Provide a moderation reason.'});
  if(action==='mute'||action==='ban'){const until=hours===0?'9999-12-31T23:59:59.999Z':new Date(Date.now()+hours*3600000).toISOString();db.transaction(()=>{db.prepare(`UPDATE users SET ${action==='mute'?'muted_until':'banned_until'}=? WHERE id=?`).run(until,target.id);audit(req.currentUser.id,target.id,action,reason);})();}
  else if(action==='unmute')db.transaction(()=>{db.prepare('UPDATE users SET muted_until=NULL WHERE id=?').run(target.id);audit(req.currentUser.id,target.id,action,reason);})();
  else if(action==='unban')db.transaction(()=>{db.prepare('UPDATE users SET banned_until=NULL WHERE id=?').run(target.id);audit(req.currentUser.id,target.id,action,reason);})();
  else return res.status(400).json({error:'Unsupported moderation action.'});
  res.json({ok:true});
});
app.get('/api/moderation/audit',requireAuth,requireModerator,(req,res)=>{const events=db.prepare(`SELECT a.action,a.reason,a.created_at AS createdAt,a.target_id AS targetId,actor.display_name AS actorName,target.display_name AS targetName FROM moderation_audit a JOIN users actor ON actor.id=a.actor_id LEFT JOIN users target ON target.id=a.target_id ORDER BY a.id DESC LIMIT 50`).all();res.json({events});});
app.post('/api/admin/users/:id/role',requireAuth,requireAdmin,csrfSynchronisedProtection,(req,res)=>{const role=clean(req.body.role,20);if(!['member','moderator','admin'].includes(role))return res.status(400).json({error:'Invalid role.'});const target=getUser(req.params.id);if(!target)return res.status(404).json({error:'Account not found.'});db.transaction(()=>{db.prepare('UPDATE users SET role=? WHERE id=?').run(role,target.id);audit(req.currentUser.id,target.id,'set_role',`Role changed to ${role}`);})();res.json({ok:true});});

};
