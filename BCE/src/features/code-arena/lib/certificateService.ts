export type CertificateScopeColumn = 'battle_id' | 'sheet_id' | 'course_id';

export function isCertificateSingleRowError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST116' ||
    /cannot coerce the result to a single json object/i.test(error.message || '')
  );
}

function shouldFallbackToAdminWrite(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false;
  return (
    error.code === '42501' ||
    isCertificateSingleRowError(error) ||
    /row-level security|permission denied/i.test(error.message || '')
  );
}

function extractMissingSchemaColumn(message: string, candidates: string[]): string | null {
  for (const col of candidates) {
    if (
      new RegExp(`['"]${col}['"]`, 'i').test(message) ||
      new RegExp(`\\.${col}\\b`, 'i').test(message) ||
      new RegExp(`\\b${col}\\b.*does not exist`, 'i').test(message)
    ) {
      return col;
    }
  }
  return null;
}

/**
 * Safely retrieves the latest certificate row owned by `userId` for a battle,
 * sheet, or course without throwing PGRST116 when zero or duplicate rows exist.
 */
export async function findLatestOwnedCertificate(args: {
  client: any;
  userId: string;
  scopeColumn: CertificateScopeColumn;
  scopeId: string;
}): Promise<{ data: any | null; error: any | null }> {
  const { client, userId, scopeColumn, scopeId } = args;
  const query = client
    .from('certificates')
    .select('*')
    .eq('user_id', userId)
    .eq(scopeColumn, scopeId);

  if (typeof query.order === 'function') {
    const res = await query.order('issued_at', { ascending: false }).limit(1);
    if (res?.error) {
      return { data: null, error: res.error };
    }
    const rows = Array.isArray(res?.data) ? res.data : res?.data ? [res.data] : [];
    return { data: rows[0] ?? null, error: null };
  }

  const fallbackRes = typeof query.maybeSingle === 'function' ? await query.maybeSingle() : await query.single();
  return {
    data: fallbackRes?.data ?? null,
    error: fallbackRes?.error && !isCertificateSingleRowError(fallbackRes.error) ? fallbackRes.error : null,
  };
}

/**
 * Safely creates or updates a user's certificate on first or repeated downloads:
 * - Uses `adminClient` when available so RLS policies allowing student SELECT +
 *   instructor INSERT never break server-verified downloads/updates with PGRST116/42501.
 * - Falls back to retrying on `adminClient` if primary client fails with 42501 or PGRST116.
 * - Handles concurrent duplicate inserts (`23505`) by re-reading cleanly without `.single()`.
 */
export async function persistOwnedCertificate(args: {
  supabase: any;
  adminClient: any | null;
  userId: string;
  scopeColumn: CertificateScopeColumn;
  scopeId: string;
  existingCert: any | null;
  insertPayload: Record<string, any>;
  updatePayload: Record<string, any>;
  optionalColumns?: string[];
}): Promise<{ data: any | null; error: any | null }> {
  const {
    supabase,
    adminClient,
    userId,
    scopeColumn,
    scopeId,
    existingCert,
    insertPayload,
    updatePayload,
    optionalColumns = [],
  } = args;

  const readClient = adminClient || supabase;
  const primaryWriteClient = adminClient || supabase;

  const executeWrite = async (client: any, payload: Record<string, any>) => {
    if (existingCert?.id) {
      return await client
        .from('certificates')
        .update(payload)
        .eq('id', existingCert.id)
        .eq('user_id', userId)
        .select()
        .maybeSingle();
    }
    return await client.from('certificates').insert(payload).select().maybeSingle();
  };

  const workingPayload = { ...(existingCert?.id ? updatePayload : insertPayload) };
  let writeRes: { data: any; error: any } = { data: null, error: null };

  for (let attempt = 0; attempt <= optionalColumns.length; attempt++) {
    let attemptRes = await executeWrite(primaryWriteClient, workingPayload);
    if (
      attemptRes?.error &&
      attemptRes.error.code !== '23505' &&
      adminClient &&
      primaryWriteClient !== adminClient &&
      shouldFallbackToAdminWrite(attemptRes.error)
    ) {
      attemptRes = await executeWrite(adminClient, workingPayload);
    }
    // If update returned 0 rows under RLS without an explicit SQL error, retry with adminClient
    if (
      existingCert?.id &&
      !attemptRes?.error &&
      !attemptRes?.data &&
      adminClient &&
      primaryWriteClient !== adminClient
    ) {
      attemptRes = await executeWrite(adminClient, workingPayload);
    }

    writeRes = attemptRes;
    if (!writeRes?.error) break;

    const missingCol = extractMissingSchemaColumn(writeRes.error.message || '', optionalColumns);
    if (missingCol && Object.prototype.hasOwnProperty.call(workingPayload, missingCol)) {
      delete workingPayload[missingCol];
      continue;
    }
    break;
  }

  if (!existingCert?.id && writeRes?.error?.code === '23505') {
    const raced = await findLatestOwnedCertificate({
      client: readClient,
      userId,
      scopeColumn,
      scopeId,
    });
    if (raced.data) {
      return { data: raced.data, error: null };
    }
    return {
      data: null,
      error: raced.error || { message: 'Certificate exists but could not be reloaded.' },
    };
  }

  if (writeRes?.error) {
    return { data: null, error: writeRes.error };
  }

  if (!writeRes?.data && existingCert?.id) {
    // Re-read authoritative row if UPDATE returned no representation
    const refreshed = await findLatestOwnedCertificate({
      client: readClient,
      userId,
      scopeColumn,
      scopeId,
    });
    if (refreshed.data) {
      return { data: refreshed.data, error: null };
    }
    return { data: existingCert, error: null };
  }

  if (!writeRes?.data) {
    return { data: null, error: { message: 'Certificate record could not be created or loaded.' } };
  }

  return { data: writeRes.data, error: null };
}
