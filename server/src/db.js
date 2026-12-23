'use strict';
const path=require('node:path'),fs=require('node:fs');
const session=require('express-session');
const Database=require('better-sqlite3');
const SERVER=path.resolve(__dirname,'..');
const dataDir = path.resolve(SERVER, process.env.DATABASE_PATH ? path.dirname(process.env.DATABASE_PATH) : './data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.resolve(SERVER, process.env.DATABASE_PATH || './data/paxsy.sqlite');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, display_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','moderator','admin')),
 created_at TEXT NOT NULL, banned_until TEXT, muted_until TEXT, deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS identities (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider TEXT NOT NULL, provider_user_id TEXT NOT NULL, email TEXT, UNIQUE(provider, provider_user_id)
);
CREATE TABLE IF NOT EXISTS posts (
 id TEXT PRIMARY KEY, author_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK(kind IN ('question','reply')),
 parent_id TEXT REFERENCES posts(id) ON DELETE CASCADE, title TEXT, body TEXT NOT NULL, created_at TEXT NOT NULL,
 deleted_at TEXT, deleted_by TEXT
);
CREATE INDEX IF NOT EXISTS posts_parent_created ON posts(parent_id, created_at);
CREATE INDEX IF NOT EXISTS posts_kind_created ON posts(kind, created_at);
CREATE TABLE IF NOT EXISTS ratings (
 rater_id TEXT NOT NULL REFERENCES users(id), target_user_id TEXT NOT NULL REFERENCES users(id), value INTEGER NOT NULL CHECK(value IN (-1,1)),
 created_at TEXT NOT NULL, PRIMARY KEY(rater_id,target_user_id), CHECK(rater_id <> target_user_id)
);
CREATE TABLE IF NOT EXISTS moderation_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor_id TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL,
 action TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
);
`);

// Store express-session data in the same SQLite database as community data.
// This avoids a second native SQLite addon and keeps all persistent state together.
class BetterSqliteSessionStore extends session.Store {
  constructor(database) {
    super();
    this.db = database;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sess TEXT NOT NULL,
        expired INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_expired_idx ON sessions(expired);
    `);
    this.selectStatement = this.db.prepare('SELECT sess, expired FROM sessions WHERE sid = ?');
    this.upsertStatement = this.db.prepare(`
      INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?)
      ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired
    `);
    this.deleteStatement = this.db.prepare('DELETE FROM sessions WHERE sid = ?');
    this.touchStatement = this.db.prepare('UPDATE sessions SET expired = ? WHERE sid = ?');
    this.cleanupStatement = this.db.prepare('DELETE FROM sessions WHERE expired <= ?');
  }

  prune() { this.cleanupStatement.run(Date.now()); }

  expiry(sess) {
    const expires = sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : NaN;
    const maxAge = Number(sess?.cookie?.maxAge);
    return Number.isFinite(expires) ? expires : Date.now() + (Number.isFinite(maxAge) && maxAge > 0 ? maxAge : 7 * 24 * 60 * 60 * 1000);
  }

  get(sid, callback) {
    try {
      const row = this.selectStatement.get(sid);
      if (!row) return callback(null, null);
      if (row.expired <= Date.now()) {
        this.deleteStatement.run(sid);
        return callback(null, null);
      }
      return callback(null, JSON.parse(row.sess));
    } catch (error) { return callback(error); }
  }

  set(sid, sess, callback = () => {}) {
    try {
      const expires = this.expiry(sess);
      this.upsertStatement.run(sid, JSON.stringify(sess), expires);
      return callback(null);
    } catch (error) { return callback(error); }
  }

  touch(sid, sess, callback = () => {}) {
    try {
      this.touchStatement.run(this.expiry(sess), sid);
      return callback(null);
    } catch (error) { return callback(error); }
  }

  destroy(sid, callback = () => {}) {
    try { this.deleteStatement.run(sid); return callback(null); }
    catch (error) { return callback(error); }
  }
}

const store=new BetterSqliteSessionStore(db);
store.prune(); setInterval(()=>store.prune(),3600000).unref();
const uploadDir = path.resolve(SERVER, process.env.UPLOAD_DIR || path.join(dataDir, 'uploads'));
fs.mkdirSync(uploadDir, { recursive: true });
module.exports={db,store,uploadDir};
