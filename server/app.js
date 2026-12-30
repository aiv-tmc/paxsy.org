'use strict';
// Paxsy website: one Express application that serves the main site, docs and community.

const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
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
const DOCS_URL = (process.env.DOCS_BASE_URL || 'https://docs.paxsy.org').replace(/\/$/, '');
const COMMUNITY_URL = (process.env.COMMUNITY_BASE_URL || 'https://community.paxsy.org').replace(/\/$/, '');
const DOCS_HOST = new URL(DOCS_URL).hostname;
const COMMUNITY_HOST = new URL(COMMUNITY_URL).hostname;
const production = process.env.NODE_ENV === 'production';
const SESSION_COOKIE = 'paxsy.sid';

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  if (production) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  process.env.SESSION_SECRET ||= crypto.randomBytes(48).toString('hex');
}

const { db, store, ready, uploadDir } = require('./src/db');
const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
app.disable('x-powered-by');
if (production && !process.env.TRUST_PROXY)
  console.warn('TRUST_PROXY is not set. Configure it behind Hostinger proxy so rate limits use visitor IPs.');
app.use(compression());
app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        // Local development runs over plain http, so requests must not be upgraded there.
        upgradeInsecureRequests: production ? [] : null,
      },
    },
  }),
);
app.use(express.json({ limit: '32kb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '8kb' }));
app.use(
  session({
    name: SESSION_COOKIE,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store,
    cookie: {
      httpOnly: true,
      secure: production,
      sameSite: process.env.APPLE_CLIENT_ID ? 'none' : 'lax',
      path: '/',
      domain: process.env.SESSION_COOKIE_DOMAIN || (production ? '.paxsy.org' : undefined),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  }),
);
app.use(passport.initialize());
app.use(passport.session());

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
app.use('/auth', authLimiter);
app.use('/api', apiLimiter);
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// Normalize the three public hosts while keeping one application and one shared account system.
app.use((req, res, next) => {
  const host = String(req.hostname || '').toLowerCase();
  if (production && host === 'www.paxsy.org') return res.redirect(301, BASE_URL + req.originalUrl);
  const baseHost = new URL(BASE_URL).hostname;
  if (host === COMMUNITY_HOST && COMMUNITY_HOST !== baseHost) {
    if (req.path === '/') req.url = '/community/';
    else if (req.path === '/new') req.url = '/community/new';
    else if (req.path === '/moderation') req.url = '/community/moderation';
    else if (req.path.startsWith('/post/')) req.url = '/community' + req.path;
    else if (req.path === '/community') req.url = '/community/';
  } else if (host === DOCS_HOST && DOCS_HOST !== baseHost) {
    if (req.path === '/') req.url = '/docs-index';
    else if (
      !req.path.startsWith('/api') &&
      !req.path.startsWith('/assets') &&
      !req.path.startsWith('/downloads') &&
      !req.path.startsWith('/docs/') &&
      req.path !== '/healthz' &&
      !req.path.includes('.')
    )
      req.url = '/docs' + req.path;
  }
  next();
});

async function start() {
  await ready;
  const auth = require('./src/auth')(BASE_URL);
  require('./src/account')(app);
  require('./src/forum')(app);
  require('./src/routes')(app, { ...auth, SESSION_COOKIE });
  require('./src/console')(app);
  await require('./src/registry')(app);
  require('./src/pages')(app, { BASE_URL, DOCS_URL, COMMUNITY_URL });

  // Scripts and styles are revalidated on every visit, so a new release appears at once.
  const fresh = {
    maxAge: '1h',
    dotfiles: 'deny',
    index: ['index.html'],
    setHeaders: (res, file) => {
      if (/\.(js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
    },
  };
  app.use(
    '/assets/vendor',
    express.static(path.join(ROOT, 'assets', 'vendor'), { maxAge: '30d', immutable: true, dotfiles: 'deny' }),
  );
  for (const dir of ['account', 'assets', 'community'])
    app.use(`/${dir}`, express.static(path.join(ROOT, dir), fresh));
  app.use('/releases', express.static(path.join(ROOT, 'releases'), { dotfiles: 'deny' }));
  app.use(
    '/uploads',
    express.static(uploadDir, {
      index: false,
      dotfiles: 'deny',
      maxAge: '30d',
      immutable: true,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
      },
    }),
  );
  app.use(
    '/downloads',
    express.static(path.join(ROOT, 'downloads'), { dotfiles: 'deny', setHeaders: (res) => res.attachment() }),
  );
  for (const file of ['index.html', 'global.css', 'global.js', 'robots.txt', 'install.sh', 'version.json']) {
    app.get(file === 'index.html' ? ['/', '/index.html'] : `/${file}`, (req, res) =>
      res.sendFile(path.join(ROOT, file), {
        maxAge: /\.(html|js|css)$/.test(file) || file === 'version.json' ? 0 : '1h',
      }),
    );
  }
  app.get('/healthz', async (req, res) => {
    try {
      await db.ping();
      res.json({ ok: true, database: 'mysql', version: require('../package.json').version });
    } catch (error) {
      res.status(503).json({ ok: false, database: 'unavailable' });
    }
  });
  app.use((req, res) => res.status(404).type('text').send('Not found'));
  app.use((error, req, res, next) => {
    console.error('Request failed:', error);
    if (res.headersSent) return next(error);
    res.status(500).json({
      error: production ? 'The server could not complete this request.' : `Server error: ${error.message}`,
    });
  });

  if (process.env.BOOTSTRAP_ADMIN_USER_ID) {
    await db.prepare("UPDATE users SET role='admin' WHERE id=?").run(process.env.BOOTSTRAP_ADMIN_USER_ID);
  }
  const server = app.listen(PORT, () =>
    console.log(
      `Paxsy ${require('../package.json').version} listening on ${BASE_URL}; docs ${DOCS_URL}; community ${COMMUNITY_URL}; OAuth: ${auth.enabledProviders.join(', ') || 'not configured'}`,
    ),
  );
  const shutdown = (signal) => {
    console.log(`${signal}: shutting down Paxsy gracefully...`);
    server.close(async () => {
      try {
        await db.close();
        process.exit(0);
      } catch (error) {
        console.error('Shutdown failed:', error);
        process.exit(1);
      }
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

start().catch((error) => {
  console.error('Paxsy startup failed:', error);
  process.exitCode = 1;
});
