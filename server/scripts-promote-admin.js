'use strict';

const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const mysql = require('mysql2/promise');

async function main() {
  const [provider, providerUserId, role = 'admin'] = process.argv.slice(2);
  if (!provider || !providerUserId || !['member', 'moderator', 'admin'].includes(role)) {
    console.error(
      'Usage: node server/scripts-promote-admin.js <provider> <provider-user-id> [member|moderator|admin]',
    );
    process.exitCode = 2;
    return;
  }
  const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    connectionLimit: 1,
  });
  try {
    const [rows] = await pool.execute(
      'SELECT user_id FROM identities WHERE provider=? AND provider_user_id=?',
      [provider, providerUserId],
    );
    if (!rows[0]) {
      console.error('No account found for that provider identity. The user must sign in once first.');
      process.exitCode = 1;
      return;
    }
    await pool.execute('UPDATE users SET role=? WHERE id=?', [role, rows[0].user_id]);
    console.log(`Updated ${provider} account to role ${role}. User ID: ${rows[0].user_id}`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Could not update administrator role:', error);
  process.exitCode = 1;
});
