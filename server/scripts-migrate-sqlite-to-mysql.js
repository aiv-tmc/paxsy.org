'use strict';

// One-time import helper for an existing SQLite community database.
// Run only after creating the destination MySQL database and configuring DB_* in server/.env.
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const TABLE_ORDER = [
  'users',
  'identities',
  'posts',
  'ratings',
  'moderation_audit',
  'reports',
  'uploads',
  'post_votes',
];

async function main() {
  const source = process.env.SQLITE_SOURCE;
  if (!source) throw new Error('Set SQLITE_SOURCE to the absolute path of the existing SQLite database.');
  if (!fs.existsSync(source)) throw new Error(`SQLite database not found: ${source}`);
  const { ready, pool, db } = require('./src/db');
  let sqlite;
  let imported = 0;
  try {
    await ready;
    sqlite = new DatabaseSync(source, { readOnly: true });
    for (const table of TABLE_ORDER) {
      const exists = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(table);
      if (!exists) {
        console.log(`Skip ${table}: table does not exist in source.`);
        continue;
      }
      const sourceColumns = sqlite
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((row) => row.name);
      const [targetColumns] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
      const targetNames = new Set(targetColumns.map((row) => row.Field));
      const columns = sourceColumns.filter((column) => targetNames.has(column));
      if (!columns.length) continue;
      let rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
      if (table === 'posts')
        rows = rows.sort(
          (a, b) =>
            (a.kind === 'question' ? 0 : 1) - (b.kind === 'question' ? 0 : 1) ||
            String(a.created_at).localeCompare(String(b.created_at)),
        );
      if (!rows.length) {
        console.log(`${table}: 0 rows`);
        continue;
      }
      const names = columns.map((column) => `\`${column.replace(/`/g, '``')}\``).join(',');
      const marks = columns.map(() => '?').join(',');
      const statement = `INSERT IGNORE INTO \`${table}\` (${names}) VALUES (${marks})`;
      let count = 0;
      for (const row of rows) {
        const values = columns.map((column) => (row[column] === undefined ? null : row[column]));
        const [result] = await pool.execute(statement, values);
        count += result.affectedRows;
      }
      imported += count;
      console.log(`${table}: ${count}/${rows.length} rows imported`);
    }
    for (let depth = 0; depth < 1000; depth++) {
      const result = await db
        .prepare(
          "UPDATE posts child JOIN posts parent ON parent.id=child.parent_id SET child.root_id=IF(parent.kind='question',parent.id,parent.root_id) WHERE child.kind='reply' AND child.root_id IS NULL AND (parent.kind='question' OR parent.root_id IS NOT NULL)",
        )
        .run();
      if (!result.changes) break;
    }
    console.log(
      `Migration finished. ${imported} rows inserted. Sessions were intentionally not copied; users will sign in again.`,
    );
  } finally {
    if (sqlite) sqlite.close();
    await db.close();
  }
}

main().catch((error) => {
  console.error('SQLite → MySQL migration failed:', error);
  process.exitCode = 1;
});
