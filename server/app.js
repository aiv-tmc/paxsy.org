'use strict';

const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const crypto = require('node:crypto');
const express = require('express');
const session = require('express-session');
const passport = require('passport');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.APP_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const production = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = production ? '__Host-paxsy.sid' : 'paxsy.sid';
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  if (production) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  process.env.SESSION_SECRET ||= crypto.randomBytes(48).toString('hex');
}

const { db, store } = require('./src/db');
const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
app.disable('x-powered-by');
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: { directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'none'"], formAction: ["'self'", 'https:']
  }}
}));
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '8kb' }));
app.use(session({
  name: SESSION_COOKIE, secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
  store: store,
  cookie: { httpOnly: true, secure: production, sameSite: production ? 'none' : 'lax', path: '/', maxAge: 1000 * 60 * 60 * 24 * 7 }
}));
app.use(passport.initialize());
app.use(passport.session());
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/auth', authLimiter);
// one address for search engines: www.paxsy.org -> paxsy.org
app.use((req, res, next) => (production && req.hostname.startsWith('www.') ? res.redirect(301, BASE_URL + req.originalUrl) : next()));
app.use('/api', apiLimiter);

const auth = require('./src/auth')(BASE_URL);
require('./src/account')(app);
require('./src/forum')(app);
require('./src/routes')(app, { ...auth, SESSION_COOKIE });

require('./src/pages')(app);

// Only public files are served, so server code and the database stay unreachable.
for (const dir of ['account', 'assets', 'community']) app.use(`/${dir}`, express.static(path.join(ROOT, dir)));
app.use('/releases', express.static(path.join(ROOT, 'releases')));
// user images: never executed, never sniffed, cached for a long time
app.use('/uploads', express.static(require('./src/db').uploadDir, { index: false, dotfiles: 'deny', maxAge: '30d', immutable: true, setHeaders: res => { res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "default-src 'none'"); } }));
app.use('/downloads', express.static(path.join(ROOT, 'downloads'), { setHeaders: res => res.attachment() }));
for (const file of ['index.html', 'global.css', 'global.js', 'robots.txt', 'install.sh', 'version.json']) app.get(file === 'index.html' ? ['/', '/index.html'] : `/${file}`, (req, res) => res.sendFile(path.join(ROOT, file)));
app.get('/healthz',(req,res)=>res.json({ok:true}));
app.use((err,req,res,next)=>{console.error(err);if(res.headersSent)return next(err);res.status(500).json({error:production?'The server could not complete this request.':'Server error: '+err.message});});
if(process.env.BOOTSTRAP_ADMIN_USER_ID){db.prepare("UPDATE users SET role='admin' WHERE id=?").run(process.env.BOOTSTRAP_ADMIN_USER_ID);}

app.listen(PORT,()=>console.log(`Paxsy website listening on ${BASE_URL} (OAuth providers: ${auth.enabledProviders.join(', ')||'none configured'})`));
