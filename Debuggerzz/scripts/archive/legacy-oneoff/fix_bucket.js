const { createClient } = require('@supabase/supabase-js');

async function fixBucket() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || (() => { throw new Error('NEXT_PUBLIC_SUPABASE_URL required'); })(),
    process.env.SUPABASE_SERVICE_ROLE_KEY || (() => { throw new Error('SUPABASE_SERVICE_ROLE_KEY required'); })()
  );
  
  const { data, error } = await supabase.storage.updateBucket('story_media', {
    public: true
  });
  
  if (error) {
    console.error('Failed to update bucket:', error);
  } else {
    console.log('Bucket is now PUBLIC!', data);
  }
}

fixBucket();
