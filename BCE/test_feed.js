const { createClient } = require('@supabase/supabase-js');
const { loadStagingSupabaseEnv } = require('./scripts/lib/staging-database');

async function testFetch() {
  loadStagingSupabaseEnv();

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data, error } = await supabase
    .from('profiles')
    .select('id, role')
    .limit(1);

  console.log('Error:', error);
  console.log('Profiles check count:', data ? data.length : 0);
}

testFetch().catch((err) => {
  console.error(err);
  process.exit(1);
});
