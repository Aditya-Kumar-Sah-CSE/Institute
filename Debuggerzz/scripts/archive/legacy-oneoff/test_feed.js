const { createClient } = require('@supabase/supabase-js');

async function testFetch() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL || (() => { throw new Error('NEXT_PUBLIC_SUPABASE_URL required'); })(),
    process.env.SUPABASE_SERVICE_ROLE_KEY || (() => { throw new Error('SUPABASE_SERVICE_ROLE_KEY required'); })()
  );
  
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .limit(1);
    
  console.log('Error:', error);
  console.log('Profiles check count:', data ? data.length : 0);
}

testFetch();
