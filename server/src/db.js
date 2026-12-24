'use strict';
const path = require('node:path'), fs = require('node:fs');
const session = require('express-session');
const mysql = require('mysql2/promise');
const { AsyncLocalStorage } = require('node:async_hooks');

const SERVER = path.resolve(__dirname, '..');
const uploadDir = path.resolve(SERVER, process.env.UPLOAD_DIR || path.join(SERVER, '..', '..', 'uploads'));
fs.mkdirSync(uploadDir, { recursive: true });
const host = process.env.DB_HOST || 'localhost';
const pool = mysql.createPool({
  host: host.startsWith('/') ? undefined : host,
  socketPath: host.startsWith('/') ? host : undefined,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  timezone: 'Z',
  decimalNumbers: true
});
function parseSql(sql) {
  const names = [];
  let out = '', inStr = false, strCh = '';
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (inStr) { out += c; if (c === strCh) { if (sql[i + 1] === strCh) { out += sql[i + 1]; i++; } else inStr = false; } continue; }
    if (c === "'" || c === '"' || c === '`') { inStr = true; strCh = c; out += c; continue; }
    if (c === '@' || c === '$' || c === ':') { let j = i + 1; while (j < sql.length && /\w/.test(sql[j])) j++; if (j > i + 1) { names.push(sql.slice(i + 1, j)); out += '?'; i = j - 1; continue; } }
    out += c;
  }
  return { sql: out, names };
}
const txStorage = new AsyncLocalStorage();
const db = {
  async exec(sql) { const conn = txStorage.getStore(); if (conn) await conn.query(sql); else await pool.query(sql); },
  prepare(sql) {
    const { sql: mysqlSql, names } = parseSql(sql), hasNamed = names.length > 0;
    const runQuery = async (...args) => { let params; if (hasNamed) { const obj = args[0] || {}; params = names.map(n => obj[n]); } else params = args.length === 1 && Array.isArray(args[0]) ? args[0] : args; const conn = txStorage.getStore(); return conn ? await conn.query(mysqlSql, params) : await pool.query(mysqlSql, params); };
    return { async run(...args) { const [result] = await runQuery(...args); return { changes: result.affectedRows, lastInsertRowid: result.insertId }; }, async get(...args) { const [rows] = await runQuery(...args); return rows[0]; }, async all(...args) { const [rows] = await runQuery(...args); return rows; } };
  },
  transaction(fn) { return async () => { const conn = await pool.getConnection(); try { await conn.beginTransaction(); const result = await txStorage.run(conn, fn); await conn.commit(); return result; } catch (err) { try { await conn.rollback(); } catch {} throw err; } finally { conn.release(); } }; },
  async close() { await pool.end(); }
};
const SCHEMA = [
`CREATE TABLE IF NOT EXISTS users (id VARCHAR(36) PRIMARY KEY, display_name VARCHAR(255) NOT NULL, role VARCHAR(20) NOT NULL DEFAULT 'member' CHECK(role IN ('member','moderator','admin')), created_at VARCHAR(40) NOT NULL, banned_until VARCHAR(40), muted_until VARCHAR(40), deleted_at VARCHAR(40)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS identities (id INT PRIMARY KEY AUTO_INCREMENT, user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider VARCHAR(40) NOT NULL, provider_user_id VARCHAR(255) NOT NULL, email VARCHAR(255), UNIQUE(provider, provider_user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS posts (id VARCHAR(36) PRIMARY KEY, author_id VARCHAR(36) NOT NULL REFERENCES users(id), kind VARCHAR(10) NOT NULL CHECK(kind IN ('question','reply')), parent_id VARCHAR(36) REFERENCES posts(id) ON DELETE CASCADE, root_id VARCHAR(36), title VARCHAR(255), body MEDIUMTEXT NOT NULL, images TEXT, created_at VARCHAR(40) NOT NULL, edited_at VARCHAR(40), deleted_at VARCHAR(40), deleted_by VARCHAR(36)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS ratings (rater_id VARCHAR(36) NOT NULL REFERENCES users(id), target_user_id VARCHAR(36) NOT NULL REFERENCES users(id), value INT NOT NULL CHECK(value IN (-1,1)), created_at VARCHAR(40) NOT NULL, PRIMARY KEY(rater_id,target_user_id), CHECK(rater_id <> target_user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS moderation_audit (id INT PRIMARY KEY AUTO_INCREMENT, actor_id VARCHAR(36) NOT NULL REFERENCES users(id), target_id VARCHAR(36) NOT NULL, action VARCHAR(100) NOT NULL, reason TEXT NOT NULL, created_at VARCHAR(40) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS sessions (sid VARCHAR(255) PRIMARY KEY, sess LONGTEXT NOT NULL, expired BIGINT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE INDEX IF NOT EXISTS posts_parent_created ON posts(parent_id, created_at)`,
`CREATE INDEX IF NOT EXISTS posts_kind_created ON posts(kind, created_at)`,
`CREATE INDEX IF NOT EXISTS sessions_expired_idx ON sessions(expired)`
];
const MIGRATIONS = [
`ALTER TABLE posts ADD COLUMN IF NOT EXISTS edited_at VARCHAR(40)`,
`ALTER TABLE posts ADD COLUMN IF NOT EXISTS root_id VARCHAR(36)`,
`ALTER TABLE posts ADD COLUMN IF NOT EXISTS images TEXT`,
`UPDATE posts SET root_id=parent_id WHERE kind='reply' AND root_id IS NULL`,
`CREATE TABLE IF NOT EXISTS reports (post_id VARCHAR(36) NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id VARCHAR(36) NOT NULL, message TEXT, PRIMARY KEY(post_id,user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`ALTER TABLE reports ADD COLUMN IF NOT EXISTS message TEXT`,
`CREATE TABLE IF NOT EXISTS uploads (file VARCHAR(255) PRIMARY KEY, user_id VARCHAR(36) NOT NULL, size BIGINT NOT NULL, post_id VARCHAR(36), created_at VARCHAR(40) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS post_votes (post_id VARCHAR(36) NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE, value INT NOT NULL CHECK(value IN (-1,1)), PRIMARY KEY(post_id,user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE INDEX IF NOT EXISTS posts_root_created ON posts(root_id, created_at)`,
`CREATE INDEX IF NOT EXISTS posts_author ON posts(author_id)`,
`CREATE INDEX IF NOT EXISTS posts_feed ON posts(kind, deleted_at, created_at)`,
`CREATE INDEX IF NOT EXISTS uploads_user ON uploads(user_id, post_id)`
];
class MysqlSessionStore extends session.Store {
  prune() { pool.query('DELETE FROM sessions WHERE expired <= ?', [Date.now()]).catch(() => {}); }
  expiry(sess) { const expires = sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : NaN; const maxAge = Number(sess?.cookie?.maxAge); return Number.isFinite(expires) ? expires : Date.now() + (Number.isFinite(maxAge) && maxAge > 0 ? maxAge : 7 * 24 * 60 * 60 * 1000); }
  get(sid, callback) { pool.query('SELECT sess, expired FROM sessions WHERE sid = ?', [sid]).then(([rows]) => { const row = rows[0]; if (!row) return callback(null, null); if (row.expired <= Date.now()) { pool.query('DELETE FROM sessions WHERE sid = ?', [sid]).catch(() => {}); return callback(null, null); } return callback(null, JSON.parse(row.sess)); }).catch(error => callback(error)); }
  set(sid, sess, callback = () => {}) { pool.query('INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE sess = VALUES(sess), expired = VALUES(expired)', [sid, JSON.stringify(sess), this.expiry(sess)]).then(() => callback(null)).catch(error => callback(error)); }
  touch(sid, sess, callback = () => {}) { pool.query('UPDATE sessions SET expired = ? WHERE sid = ?', [this.expiry(sess), sid]).then(() => callback(null)).catch(error => callback(error)); }
  destroy(sid, callback = () => {}) { pool.query('DELETE FROM sessions WHERE sid = ?', [sid]).then(() => callback(null)).catch(error => callback(error)); }
}
const store = new MysqlSessionStore();
const ready = (async () => { for (const stmt of SCHEMA) await pool.query(stmt); for (const stmt of MIGRATIONS) { try { await pool.query(stmt); } catch (e) {} } store.prune(); })().catch(err => { console.error('Database schema initialization failed:', err); throw err; });
setInterval(() => store.prune(), 3600000).unref();
module.exports = { db, store, uploadDir, ready };
