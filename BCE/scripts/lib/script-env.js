const fs = require('fs');
const path = require('path');

const PRIVILEGED_CREATOR_ROLES = [
  'super_admin',
  'superadmin',
  'platform_owner',
  'root_admin',
  'admin',
  'developer',
  'instructor',
];

function parseEnvFile(envPath) {
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^(?:export\s+)?([^=\s]+)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    const rawVal = match[2].trim();
    const val = rawVal.replace(/^(['"])(.*)\1$/, '$2');
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

/**
 * Load environment variables safely for CLI seed/verification scripts.
 * Priority: existing process.env > ENV_FILE (if set) > <bceRoot>/.env (if present).
 */
function loadScriptEnv({
  bceRoot = path.resolve(__dirname, '..', '..'),
  requireDatabaseUrl = true,
  requireSupabase = false,
} = {}) {
  const explicitEnv = process.env.ENV_FILE;
  if (explicitEnv) {
    const resolvedEnv = path.isAbsolute(explicitEnv)
      ? explicitEnv
      : path.resolve(bceRoot, explicitEnv);
    if (!fs.existsSync(resolvedEnv)) {
      throw new Error(`ENV_FILE not found at ${resolvedEnv}`);
    }
    parseEnvFile(resolvedEnv);
  } else {
    const defaultEnv = path.join(bceRoot, '.env');
    if (fs.existsSync(defaultEnv)) {
      parseEnvFile(defaultEnv);
    }
  }

  const missing = [];
  if (requireDatabaseUrl && !process.env.DATABASE_URL) {
    missing.push('DATABASE_URL');
  }
  if (requireSupabase) {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      missing.push('NEXT_PUBLIC_SUPABASE_URL');
    }
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
      missing.push('SUPABASE_SERVICE_ROLE_KEY');
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. Pass them via environment or set ENV_FILE.`
    );
  }

  return process.env;
}

function getRoleRank(role) {
  const normalized = String(role || '').trim().toLowerCase();
  if (normalized === 'super_admin' || normalized === 'superadmin') return 1;
  if (normalized === 'platform_owner' || normalized === 'root_admin') return 2;
  if (normalized === 'admin') return 3;
  if (normalized === 'developer') return 4;
  if (normalized === 'instructor') return 5;
  return 99;
}

/**
 * Resolve creator UUID in public.profiles using postgres.js sql client.
 * Uses preferredId when present, falling back cleanly to staging super_admin/admin/instructor profiles.
 */
async function resolveCreatorId(sql, preferredId, { allowInstructor = true } = {}) {
  if (preferredId) {
    const preferredRows = await sql`
      SELECT id FROM public.profiles WHERE id = ${preferredId} LIMIT 1
    `;
    if (preferredRows.length > 0) {
      return preferredRows[0].id;
    }
  }

  const allowedRoles = allowInstructor
    ? PRIVILEGED_CREATOR_ROLES
    : PRIVILEGED_CREATOR_ROLES.filter((r) => r !== 'instructor');

  const fallbackRows = await sql`
    SELECT id, role
    FROM public.profiles
    WHERE lower(trim(role)) = ANY(${allowedRoles})
    ORDER BY
      CASE lower(trim(role))
        WHEN 'super_admin' THEN 1
        WHEN 'superadmin' THEN 1
        WHEN 'platform_owner' THEN 2
        WHEN 'root_admin' THEN 2
        WHEN 'admin' THEN 3
        WHEN 'developer' THEN 4
        WHEN 'instructor' THEN 5
        ELSE 99
      END,
      created_at ASC NULLS LAST
    LIMIT 1
  `;

  if (fallbackRows.length === 0) {
    throw new Error(
      'No super_admin/admin/instructor profile found in public.profiles. Sign up a staging admin first.'
    );
  }

  return fallbackRows[0].id;
}

/**
 * Resolve creator UUID in public.profiles using @supabase/supabase-js client.
 */
async function resolveCreatorIdSupabase(supabase, preferredId, { allowInstructor = true } = {}) {
  if (preferredId) {
    const { data: preferredRows, error: preferredErr } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', preferredId)
      .limit(1);
    if (preferredErr) {
      throw new Error(`Failed querying preferred creator profile: ${preferredErr.message}`);
    }
    if (preferredRows && preferredRows.length > 0) {
      return preferredRows[0].id;
    }
  }

  const allowedRoles = allowInstructor
    ? PRIVILEGED_CREATOR_ROLES
    : PRIVILEGED_CREATOR_ROLES.filter((r) => r !== 'instructor');

  const { data: candidates, error: fallbackErr } = await supabase
    .from('profiles')
    .select('id, role, created_at')
    .in('role', allowedRoles);

  if (fallbackErr) {
    throw new Error(`Failed querying fallback admin profiles: ${fallbackErr.message}`);
  }

  const sorted = (candidates || []).slice().sort((a, b) => {
    const rankDiff = getRoleRank(a.role) - getRoleRank(b.role);
    if (rankDiff !== 0) return rankDiff;
    const tA = a.created_at ? Date.parse(a.created_at) : Number.MAX_SAFE_INTEGER;
    const tB = b.created_at ? Date.parse(b.created_at) : Number.MAX_SAFE_INTEGER;
    return tA - tB;
  });

  if (sorted.length === 0) {
    throw new Error(
      'No super_admin/admin/instructor profile found in public.profiles. Sign up a staging admin first.'
    );
  }

  return sorted[0].id;
}

module.exports = {
  PRIVILEGED_CREATOR_ROLES,
  loadScriptEnv,
  resolveCreatorId,
  resolveCreatorIdSupabase,
};
