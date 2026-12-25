'use strict';
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const passport = require('passport');
const helmet = require('helmet');
const compression = require('compression');
const { rateLimit } = require('express-rate-limit');
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.APP_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const production = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = production ? '__Host-paxsy.sid' : 'paxsy.sid';
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) { if (production) throw new Error('SESSION_SECRET must contain at least 32 characters.'); process.env.SESSION_SECRET ||= crypto.randomBytes(48).toString('hex'); }
const { db, store, ready } = require('./src/db');
const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
app.disable('x-powered-by');
if (production && !process.env.TRUST_PROXY) console.warn('TRUST_PROXY is not set: behind a proxy every visitor will look like the same address to the rate limits. Set TRUST_PROXY=1.');
app.use(compression());
app.use(helmet({ crossOriginEmbedderPolicy: false, contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", 'unsafe-inline', 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'none'"], formAction: ["'self'"] } } }));
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '8kb' }));
app.use(session({ name: SESSION_COOKIE, secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false, store: store, cookie: { httpOnly: true, secure: production, sameSite: process.env.APPLE_CLIENT_ID ? 'none' : 'lax', path: '/', maxAge: 1000 * 60 * 60 * 24 * 7 } }));
app.use(passport.initialize()); app.use(passport.session());
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/auth', authLimiter); app.use((req, res, next) => (production && req.hostname.startsWith('www.') ? res.redirect(301, BASE_URL + req.originalUrl) : next())); app.use('/api', apiLimiter); app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const auth = require('./src/auth')(BASE_URL); require('./src/account')(app); require('./src/forum')(app); require('./src/routes')(app, { ...auth, SESSION_COOKIE }); require('./src/pages')(app);
const fresh = { maxAge: '1h', dotfiles: 'deny', index: ['index.html'] };
app.use('/assets/vendor', express.static(path.join(ROOT, 'assets', 'vendor'), { maxAge: '30d', immutable: true, dotfiles: 'deny' })); for (const dir of ['account', 'assets', 'community']) app.use(`/${dir}`, express.static(path.join(ROOT, dir), fresh)); app.use('/releases', express.static(path.join(ROOT, 'releases'))); app.use('/uploads', express.static(require('./src/db').uploadDir, { index: false, dotfiles: 'deny', maxAge: '30d', immutable: true, setHeaders: res => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', 'default-src none'); } })); app.use('/downloads', express.static(path.join(ROOT, 'downloads'), { setHeaders: res => res.attachment() })); for (const file of ['index.html','global.css','global.js','robots.txt','install.sh','version.json']) app.get(file === 'index.html' ? ['/', '/index.html'] : `/${file}`, (req,res) => res.sendFile(path.join(ROOT,file), {maxAge:file.endsWith('.html')||file==='version.json'?0:'1h'}));
app.get('/healthz',(req,res)=>res.json({ok:true}));
app.use((err,req,res,next)=>{console.error(err);if(res.headersSent)return next(err);res.status(500).json({error:production?'The server could not complete this request.':'Server error: '+err.message});});
<<<<<<< HEAD
(async()=>{await ready;if(process.env.BOOTSTRAP_ADMIN_USER_ID){await db.prepare("UPDATE users SET role='admin' WHERE id=?").run(process.env.BOOTSTRAP_ADMIN_USER_ID).catch(e=>console.error('Bootstrap admin failed:',e));}const server=app.listen(PORT,()=>console.log(`Paxsy website listening on ${BASE_URL} (OAuth providers: ${auth.enabledProviders.join(', ')||'none configured'})`));process.on('unhandledRejection',err=>console.error('Unhandled rejection:',err));for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(()=>{db.close().catch(()=>{}).finally(()=>process.exit(0));}));})().catch(err=>{console.error('Failed to start:',err);process.exit(1);});
=======
if(process.env.BOOTSTRAP_ADMIN_USER_ID){db.prepare("UPDATE users SET role='admin' WHERE id=?").run(process.env.BOOTSTRAP_ADMIN_USER_ID);}

const server = app.listen(PORT, () => console.log(`Paxsy website build ${require('../package.json').version} listening on ${BASE_URL} (OAuth providers: ${auth.enabledProviders.join(', ')||'none configured'})`));
// Keep serving after a stray rejected promise, and close the database cleanly when the host stops the app.
process.on('unhandledRejection', err => console.error('Unhandled rejection:', err));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => { try { db.close(); } catch {} process.exit(0); }));
>>>>>>> 748a8dc (v16)
