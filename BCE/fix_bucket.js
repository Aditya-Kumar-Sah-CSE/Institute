const { createClient } = require('@supabase/supabase-js');
const { loadStagingSupabaseEnv } = require('./scripts/lib/staging-database');

async function fixBucket() {
  loadStagingSupabaseEnv();

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data, error } = await supabase.storage.updateBucket('story_media', {
    public: true,
  });

  if (error) {
    console.error('Failed to update bucket:', error);
    process.exitCode = 1;
  } else {
    console.log('Bucket is now PUBLIC!', data);
  }
}

fixBucket().catch((err) => {
  console.error(err);
  process.exit(1);
});
