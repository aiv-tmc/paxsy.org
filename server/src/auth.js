'use strict';
// OAuth sign-in: one Passport strategy per provider that has credentials configured.
const path = require('node:path'),
  fs = require('node:fs');
const passport = require('passport');
const { db } = require('./db');
const { now, uid, clean, getUser } = require('./users');
module.exports = (BASE_URL) => {
  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser((id, done) => {
    getUser(id)
      .then((u) => done(null, u || false))
      .catch((e) => done(e));
  });
  const enabledProviders = [];
  function attachStrategy(name, Strategy, options, profileMapper) {
    if (!options.clientID || !options.clientSecret) return;
    const callbackURL = `${BASE_URL}/auth/${name}/callback`;
    const verify = async (...args) => {
      const done = args[args.length - 1];
      const profile = [...args.slice(0, -1)]
        .reverse()
        .find(
          (value) =>
            value &&
            typeof value === 'object' &&
            (value.id || value.sub || value.displayName || value.emails),
        );
      try {
        const providerId = String(profile.id || profile.sub || '');
        if (!providerId) return done(new Error('Identity provider did not return a stable account ID.'));
        const mapped = profileMapper(profile);
        const existing = await db
          .prepare('SELECT user_id FROM identities WHERE provider=? AND provider_user_id=?')
          .get(name, providerId);
        let userId = existing?.user_id;
        if (userId) {
          await db
            .prepare('UPDATE users SET display_name=? WHERE id=? AND deleted_at IS NULL')
            .run(mapped.displayName, userId);
        } else {
          userId = uid();
          await db
            .prepare('INSERT INTO users(id,display_name,created_at) VALUES(?,?,?)')
            .run(userId, mapped.displayName, now());
          await db
            .prepare('INSERT INTO identities(user_id,provider,provider_user_id,email) VALUES(?,?,?,?)')
            .run(userId, name, providerId, mapped.email || null);
        }
        const user = await getUser(userId);
        if (!user) return done(null, false);
        done(null, { id: user.id });
      } catch (error) {
        done(error);
      }
    };
    passport.use(name, new Strategy({ ...options, callbackURL }, verify));
    enabledProviders.push(name);
  }
  const commonName = (p) =>
    clean(p.displayName || p.username || p.name?.givenName || p.emails?.[0]?.value || 'Paxsy developer', 80);
  attachStrategy(
    'github',
    require('passport-github2').Strategy,
    {
      clientID: process.env.GITHUB_CLIENT_ID,
      clientSecret: process.env.GITHUB_CLIENT_SECRET,
      scope: ['user:email'],
    },
    (p) => ({ displayName: commonName(p), email: p.emails?.[0]?.value }),
  );
  attachStrategy(
    'google',
    require('passport-google-oauth20').Strategy,
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      scope: ['profile', 'email'],
    },
    (p) => ({ displayName: commonName(p), email: p.emails?.[0]?.value }),
  );
  attachStrategy(
    'linkedin',
    require('passport-linkedin-oauth2').Strategy,
    {
      clientID: process.env.LINKEDIN_CLIENT_ID,
      clientSecret: process.env.LINKEDIN_CLIENT_SECRET,
      scope: ['r_liteprofile', 'r_emailaddress'],
      state: true,
    },
    (p) => ({ displayName: commonName(p), email: p.emails?.[0]?.value }),
  );
  attachStrategy(
    'gitlab',
    require('passport-gitlab2').Strategy,
    {
      clientID: process.env.GITLAB_CLIENT_ID,
      clientSecret: process.env.GITLAB_CLIENT_SECRET,
      scope: ['read_user'],
    },
    (p) => ({ displayName: commonName(p), email: p.emails?.[0]?.value }),
  );
  attachStrategy(
    'microsoft',
    require('passport-microsoft').Strategy,
    {
      clientID: process.env.MICROSOFT_CLIENT_ID,
      clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
      scope: ['user.read'],
    },
    (p) => ({ displayName: commonName(p), email: p.emails?.[0]?.value }),
  );
  if (
    process.env.APPLE_CLIENT_ID &&
    process.env.APPLE_TEAM_ID &&
    process.env.APPLE_KEY_ID &&
    process.env.APPLE_PRIVATE_KEY_PATH
  ) {
    const privateKeyString = fs.readFileSync(
      path.resolve(__dirname, '..', process.env.APPLE_PRIVATE_KEY_PATH),
      'utf8',
    );
    attachStrategy(
      'apple',
      require('passport-apple').Strategy,
      {
        clientID: process.env.APPLE_CLIENT_ID,
        teamID: process.env.APPLE_TEAM_ID,
        keyID: process.env.APPLE_KEY_ID,
        privateKeyString,
        scope: ['name', 'email'],
      },
      (p) => ({ displayName: commonName(p), email: p.email }),
    );
  }
  return { enabledProviders, attachStrategy };
};
