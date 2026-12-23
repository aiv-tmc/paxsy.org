'use strict';
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const Database = require('better-sqlite3');
const db = new Database(path.resolve(__dirname, process.env.DATABASE_PATH || './data/paxsy.sqlite'));
const [provider, providerUserId, role='admin'] = process.argv.slice(2);
if (!provider || !providerUserId || !['member','moderator','admin'].includes(role)) {
  console.error('Usage: node scripts-promote-admin.js <provider> <provider-user-id> [member|moderator|admin]');
  process.exit(2);
}
const identity = db.prepare('SELECT user_id FROM identities WHERE provider=? AND provider_user_id=?').get(provider, providerUserId);
if (!identity) { console.error('No account found for that provider identity. The user must sign in once first.'); process.exit(1); }
db.prepare('UPDATE users SET role=? WHERE id=?').run(role, identity.user_id);
console.log(`Updated ${provider} account ${providerUserId} to role ${role}. User ID: ${identity.user_id}`);
