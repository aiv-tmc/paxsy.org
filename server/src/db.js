'use strict';
// MySQL connection, schema creation and the session store.

const path = require('node:path');
const fs = require('node:fs');
const session = require('express-session');
const mysql = require('mysql2/promise');
const { AsyncLocalStorage } = require('node:async_hooks');

const SERVER = path.resolve(__dirname, '..');
const uploadDir = path.resolve(SERVER, process.env.UPLOAD_DIR || path.join(SERVER, '..', '..', 'uploads'));
fs.mkdirSync(uploadDir, { recursive: true });

const databaseUrl = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
if (databaseUrl && databaseUrl.protocol !== 'mysql:')
  throw new Error('DATABASE_URL must use the mysql:// scheme.');
const host = process.env.DB_HOST || databaseUrl?.hostname || '127.0.0.1';
const pool = mysql.createPool({
  host: host.startsWith('/') ? undefined : host,
  socketPath: host.startsWith('/') ? host : undefined,
  port: Number(process.env.DB_PORT) || Number(databaseUrl?.port) || 3306,
  user: process.env.DB_USER || (databaseUrl ? decodeURIComponent(databaseUrl.username) : undefined),
  password: process.env.DB_PASSWORD || (databaseUrl ? decodeURIComponent(databaseUrl.password) : undefined),
  database:
    process.env.DB_NAME ||
    (databaseUrl ? decodeURIComponent(databaseUrl.pathname.replace(/^\//, '')) : undefined),
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: Math.max(2, Math.min(20, Number(process.env.DB_POOL_SIZE) || 10)),
  queueLimit: 100,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  timezone: 'Z',
  decimalNumbers: true,
  namedPlaceholders: true,
  supportBigNumbers: true,
  bigNumberStrings: false,
});

const txStorage = new AsyncLocalStorage();
const query = async (sql, params = []) => {
  const conn = txStorage.getStore() || pool;
  return conn.execute(sql, params);
};
const db = {
  async exec(sql) {
    const conn = txStorage.getStore() || pool;
    await conn.query(sql);
  },
  prepare(sql) {
    return {
      async run(...args) {
        const params =
          args.length === 1 && args[0] && !Array.isArray(args[0]) && typeof args[0] === 'object'
            ? args[0]
            : args.length === 1 && Array.isArray(args[0])
              ? args[0]
              : args;
        const [result] = await query(sql, params);
        return { changes: result.affectedRows, lastInsertRowid: result.insertId };
      },
      async get(...args) {
        const params =
          args.length === 1 && args[0] && !Array.isArray(args[0]) && typeof args[0] === 'object'
            ? args[0]
            : args.length === 1 && Array.isArray(args[0])
              ? args[0]
              : args;
        const [rows] = await query(sql, params);
        return rows[0];
      },
      async all(...args) {
        const params =
          args.length === 1 && args[0] && !Array.isArray(args[0]) && typeof args[0] === 'object'
            ? args[0]
            : args.length === 1 && Array.isArray(args[0])
              ? args[0]
              : args;
        const [rows] = await query(sql, params);
        return rows;
      },
    };
  },
  transaction(fn) {
    return async () => {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await txStorage.run(conn, fn);
        await conn.commit();
        return result;
      } catch (error) {
        try {
          await conn.rollback();
        } catch (rollbackError) {
          console.error('Database rollback failed:', rollbackError);
        }
        throw error;
      } finally {
        conn.release();
      }
    };
  },
  async close() {
    await pool.end();
  },
  async ping() {
    const [rows] = await pool.query('SELECT 1 AS ok');
    return rows[0]?.ok === 1;
  },
};

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    display_name VARCHAR(255) NOT NULL,
    role ENUM('member','moderator','admin') NOT NULL DEFAULT 'member',
    created_at VARCHAR(40) NOT NULL,
    banned_until VARCHAR(40) NULL,
    muted_until VARCHAR(40) NULL,
    deleted_at VARCHAR(40) NULL,
    INDEX users_created (created_at),
    INDEX users_display_name (display_name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS identities (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    provider VARCHAR(40) NOT NULL,
    provider_user_id VARCHAR(255) NOT NULL,
    email VARCHAR(255) NULL,
    UNIQUE KEY identities_provider_user (provider, provider_user_id),
    INDEX identities_user (user_id),
    CONSTRAINT identities_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS posts (
    id VARCHAR(36) PRIMARY KEY,
    author_id VARCHAR(36) NOT NULL,
    kind ENUM('question','reply') NOT NULL,
    parent_id VARCHAR(36) NULL,
    root_id VARCHAR(36) NULL,
    title VARCHAR(255) NULL,
    body MEDIUMTEXT NOT NULL,
    images TEXT NULL,
    created_at VARCHAR(40) NOT NULL,
    edited_at VARCHAR(40) NULL,
    deleted_at VARCHAR(40) NULL,
    deleted_by VARCHAR(36) NULL,
    INDEX posts_parent_created (parent_id, created_at),
    INDEX posts_root_created (root_id, created_at),
    INDEX posts_author (author_id),
    INDEX posts_feed (kind, deleted_at, created_at),
    CONSTRAINT posts_author_fk FOREIGN KEY (author_id) REFERENCES users(id),
    CONSTRAINT posts_parent_fk FOREIGN KEY (parent_id) REFERENCES posts(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS ratings (
    rater_id VARCHAR(36) NOT NULL,
    target_user_id VARCHAR(36) NOT NULL,
    value TINYINT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    PRIMARY KEY (rater_id, target_user_id),
    CONSTRAINT ratings_rater_fk FOREIGN KEY (rater_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT ratings_target_fk FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS moderation_audit (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    actor_id VARCHAR(36) NOT NULL,
    target_id VARCHAR(36) NOT NULL,
    action VARCHAR(100) NOT NULL,
    reason TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX moderation_created (created_at),
    CONSTRAINT moderation_actor_fk FOREIGN KEY (actor_id) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS sessions (
    sid VARCHAR(255) PRIMARY KEY,
    sess LONGTEXT NOT NULL,
    expired BIGINT NOT NULL,
    INDEX sessions_expired_idx (expired)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS reports (
    post_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    message TEXT NULL,
    PRIMARY KEY (post_id, user_id),
    CONSTRAINT reports_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT reports_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS uploads (
    file VARCHAR(255) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    size BIGINT NOT NULL,
    post_id VARCHAR(36) NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX uploads_user (user_id, post_id),
    CONSTRAINT uploads_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT uploads_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  `CREATE TABLE IF NOT EXISTS post_votes (
    post_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    value TINYINT NOT NULL,
    PRIMARY KEY (post_id, user_id),
    CONSTRAINT votes_post_fk FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    CONSTRAINT votes_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

async function hasColumn(table, column) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    )
    .get(table, column);
  return Number(row?.n || 0) > 0;
}
async function ensureColumn(table, column, definition) {
  if (await hasColumn(table, column)) return;
  try {
    await db.exec(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  } catch (error) {
    if (error.code !== 'ER_DUP_FIELDNAME') throw error;
  }
}
async function ensureIndex(table, name, columns) {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    )
    .get(table, name);
  if (!Number(row?.n || 0)) {
    try {
      await db.exec(`CREATE INDEX \`${name}\` ON \`${table}\` (${columns})`);
    } catch (error) {
      if (error.code !== 'ER_DUP_KEYNAME') throw error;
    }
  }
}

class MysqlSessionStore extends session.Store {
  prune() {
    pool
      .query('DELETE FROM sessions WHERE expired <= ?', [Date.now()])
      .catch((error) => console.error('Session cleanup failed:', error));
  }
  expiry(sess) {
    const expires = sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : NaN;
    const maxAge = Number(sess?.cookie?.maxAge);
    return Number.isFinite(expires)
      ? expires
      : Date.now() + (Number.isFinite(maxAge) && maxAge > 0 ? maxAge : 7 * 24 * 60 * 60 * 1000);
  }
  get(sid, callback) {
    pool
      .execute('SELECT sess, expired FROM sessions WHERE sid = ?', [sid])
      .then(([rows]) => {
        const row = rows[0];
        if (!row) return callback(null, null);
        if (Number(row.expired) <= Date.now()) {
          pool.execute('DELETE FROM sessions WHERE sid = ?', [sid]).catch(() => {});
          return callback(null, null);
        }
        try {
          return callback(null, JSON.parse(row.sess));
        } catch (error) {
          return callback(error);
        }
      })
      .catch(callback);
  }
  set(sid, sess, callback = () => {}) {
    pool
      .execute(
        'INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE sess = VALUES(sess), expired = VALUES(expired)',
        [sid, JSON.stringify(sess), this.expiry(sess)],
      )
      .then(() => callback(null))
      .catch(callback);
  }
  touch(sid, sess, callback = () => {}) {
    pool
      .execute('UPDATE sessions SET expired = ? WHERE sid = ?', [this.expiry(sess), sid])
      .then(() => callback(null))
      .catch(callback);
  }
  destroy(sid, callback = () => {}) {
    pool
      .execute('DELETE FROM sessions WHERE sid = ?', [sid])
      .then(() => callback(null))
      .catch(callback);
  }
}

const store = new MysqlSessionStore();
const ready = (async () => {
  if (
    !(process.env.DB_USER || databaseUrl?.username) ||
    !(process.env.DB_NAME || (databaseUrl?.pathname && databaseUrl.pathname.length > 1))
  )
    throw new Error('Configure DATABASE_URL or DB_USER and DB_NAME before starting Paxsy.');
  const attempts = Math.max(1, Math.min(10, Number(process.env.DB_CONNECT_ATTEMPTS) || 6));
  let connected = false;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await pool.query('SELECT 1');
      connected = true;
      break;
    } catch (error) {
      if (attempt === attempts) throw error;
      const delay = Math.min(15000, 1000 * 2 ** (attempt - 1));
      console.warn(
        `MySQL connection attempt ${attempt}/${attempts} failed; retrying in ${delay}ms: ${error.message}`,
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  if (!connected) throw new Error('Could not connect to MySQL.');
  for (const statement of TABLES) await pool.query(statement);
  await ensureColumn('posts', 'edited_at', 'VARCHAR(40) NULL');
  await ensureColumn('posts', 'root_id', 'VARCHAR(36) NULL');
  await ensureColumn('posts', 'images', 'TEXT NULL');
  await ensureColumn('reports', 'message', 'TEXT NULL');
  for (let depth = 0; depth < 1000; depth++) {
    const result = await db
      .prepare(
        "UPDATE posts child JOIN posts parent ON parent.id=child.parent_id SET child.root_id=IF(parent.kind='question',parent.id,parent.root_id) WHERE child.kind='reply' AND child.root_id IS NULL AND (parent.kind='question' OR parent.root_id IS NOT NULL)",
      )
      .run();
    if (!result.changes) break;
  }
  await ensureIndex('posts', 'posts_parent_created', 'parent_id, created_at');
  await ensureIndex('posts', 'posts_root_created', 'root_id, created_at');
  await ensureIndex('posts', 'posts_author', 'author_id');
  await ensureIndex('posts', 'posts_feed', 'kind, deleted_at, created_at');
  await ensureIndex('sessions', 'sessions_expired_idx', 'expired');
  await ensureIndex('uploads', 'uploads_user', 'user_id, post_id');
  store.prune();
  setInterval(() => store.prune(), 60 * 60 * 1000).unref();
  console.log('MySQL schema is ready.');
})().catch((error) => {
  console.error('MySQL initialization failed:', error);
  throw error;
});

module.exports = { db, store, uploadDir, ready, pool };
