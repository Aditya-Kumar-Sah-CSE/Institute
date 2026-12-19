const { createClient } = require('@supabase/supabase-js');

async function testBucket() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || (() => { throw new Error('NEXT_PUBLIC_SUPABASE_URL required'); })(),
    process.env.SUPABASE_SERVICE_ROLE_KEY || (() => { throw new Error('SUPABASE_SERVICE_ROLE_KEY required'); })()
  );
  
  const { data, error } = await supabase.storage.getBucket('story_media');
  console.log('Bucket check:', data, error);
}

testBucket();
