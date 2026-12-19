const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const envPath = path.resolve(__dirname, '../../.env');
const env = {};
fs.readFileSync(envPath, 'utf8')
  .split('\n')
  .forEach((line) => {
    const idx = line.indexOf('=');
    if (idx > 0) {
      const k = line.slice(0, idx).trim();
      let v = line.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      env[k] = v;
    }
  });

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const linksPath = path.resolve(
  __dirname,
  '../../src/features/code-arena/data/dsa-roadmap/external_links.json'
);
const linksByCode = JSON.parse(fs.readFileSync(linksPath, 'utf8'));

function pickPrimaryUrl(links) {
  if (!Array.isArray(links) || links.length === 0) return null;
  const freeLc = links.find((l) => l.platform === 'leetcode' && !l.premium);
  if (freeLc) return freeLc.url;
  const anyFree = links.find((l) => !l.premium);
  return (anyFree || links[0]).url;
}

async function run() {
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const codes = Object.keys(linksByCode);
  const { data: rows, error } = await supabase
    .from('coding_problems')
    .select('id, external_problem_id, external_url, metadata')
    .in('external_problem_id', codes);

  if (error) throw error;
  console.log(`Found ${rows.length} matching coding_problems rows for ${codes.length} codes.`);

  let updated = 0;
  let skipped = 0;
  for (const row of rows || []) {
    const code = row.external_problem_id;
    const links = linksByCode[code] || [];
    if (!links.length) {
      skipped++;
      continue;
    }
    const primaryUrl = pickPrimaryUrl(links);
    const nextMeta = {
      ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
      external_links: links,
    };
    const { error: uErr } = await supabase
      .from('coding_problems')
      .update({
        external_url: primaryUrl || row.external_url || null,
        metadata: nextMeta,
      })
      .eq('id', row.id);
    if (uErr) {
      console.error(`Failed updating ${code} (${row.id}):`, uErr.message);
    } else {
      updated++;
    }
  }

  console.log(`Done! updated=${updated}, skipped_empty=${skipped}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

