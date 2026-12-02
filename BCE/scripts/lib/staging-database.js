const { loadScriptEnv } = require('./script-env');

const STAGING_PROJECT_REF = 'ggisjcegbcvxwgczwdbd';

function loadStagingDatabaseUrl() {
  if (!process.env.ENV_FILE) {
    throw new Error('Set ENV_FILE to an explicit staging-only environment file. The default .env is not loaded.');
  }

  loadScriptEnv({ requireDatabaseUrl: true });

  let parsed;
  try {
    parsed = new URL(process.env.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL is missing or invalid.');
  }

  const decodedUsername = decodeURIComponent(parsed.username);
  const isStagingHost = parsed.hostname.toLowerCase().includes(STAGING_PROJECT_REF);
  const isStagingUser = decodedUsername.toLowerCase().includes(STAGING_PROJECT_REF);
  if (!isStagingHost && !isStagingUser) {
    throw new Error('Refusing database access: DATABASE_URL does not identify the approved staging project.');
  }

  return process.env.DATABASE_URL;
}

function loadStagingSupabaseEnv() {
  if (!process.env.ENV_FILE) {
    throw new Error('Set ENV_FILE to an explicit staging-only environment file. The default .env is not loaded.');
  }

  loadScriptEnv({ requireDatabaseUrl: false, requireSupabase: true });

  let parsed;
  try {
    parsed = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  } catch {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is missing or invalid.');
  }

  if (!parsed.hostname.toLowerCase().includes(STAGING_PROJECT_REF)) {
    throw new Error('Refusing Supabase access: URL does not identify the approved staging project.');
  }

  return process.env;
}

module.exports = { loadStagingDatabaseUrl, loadStagingSupabaseEnv };
