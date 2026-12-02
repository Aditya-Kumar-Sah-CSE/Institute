const { createClient } = require('@supabase/supabase-js');
const { loadStagingSupabaseEnv } = require('./scripts/lib/staging-database');

async function testBucket() {
  loadStagingSupabaseEnv();

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data, error } = await supabase.storage.getBucket('story_media');
  console.log('Bucket check:', data, error);
}

testBucket().catch((err) => {
  console.error(err);
  process.exit(1);
});
