const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { loadStagingDatabaseUrl } = require('../lib/staging-database');

async function main() {
  const connectionString = loadStagingDatabaseUrl();
  const migrationPath = path.resolve(__dirname, '../../supabase/migrations/160_security_remediation_hardening.sql');
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    await client.query(migrationSql);
    console.log('Migration 160 applied successfully to the verified staging project.');
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(`Migration 160 failed: ${error.message}`);
  process.exitCode = 1;
});
