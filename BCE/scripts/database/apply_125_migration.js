const postgres = require('postgres');
const { loadStagingDatabaseUrl } = require('../lib/staging-database');

async function main() {
  const connectionString = loadStagingDatabaseUrl();
  const sql = postgres(connectionString, { ssl: { rejectUnauthorized: false } });

  try {
    console.log('Updating student_external_accounts_platform_check constraint to include GEEKSFORGEEKS...');

    await sql`
      ALTER TABLE public.student_external_accounts
        DROP CONSTRAINT IF EXISTS student_external_accounts_platform_check;
    `;

    await sql`
      ALTER TABLE public.student_external_accounts
        ADD CONSTRAINT student_external_accounts_platform_check
        CHECK (platform IN ('CODEFORCES', 'LEETCODE', 'CODECHEF', 'GEEKSFORGEEKS'));
    `;

    console.log('SUCCESS: platform check constraint now allows CODEFORCES, LEETCODE, CODECHEF, GEEKSFORGEEKS');
  } catch (err) {
    console.error('Error applying migration:', err);
  } finally {
    await sql.end();
  }
}

main();
