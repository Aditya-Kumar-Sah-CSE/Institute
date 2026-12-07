export interface SafeProfileSummary {
  id: string;
  name: string | null;
  role?: string | null;
}

/**
 * Formats Supabase / PostgREST errors cleanly so Next.js Dev Console never displays an opaque `{}`.
 */
export function formatSupabaseError(error: any): string {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  if (error instanceof Error && error.message) return error.message;

  const parts = [
    error.code ? `[${error.code}]` : null,
    error.message || null,
    error.details || null,
    error.hint ? `(Hint: ${error.hint})` : null,
  ].filter(Boolean);

  if (parts.length > 0) return parts.join(' ');
  try {
    const serialized = JSON.stringify(error);
    return serialized && serialized !== '{}' ? serialized : 'Database query failed';
  } catch {
    return 'Database query failed';
  }
}

/**
 * Resolves minimal public profile fields by user IDs without relying on PostgREST FK embeds
 * onto Postgres views (`public_profiles` lacks foreign keys for PostgREST embedding).
 * Queries `public_profiles` first (Migration 160+) and falls back to `profiles` if unavailable.
 */
export async function fetchProfilesMapByIds(
  supabase: any,
  userIds: string[],
  options?: { includeRole?: boolean }
): Promise<Map<string, SafeProfileSummary>> {
  const uniqueIds = Array.from(new Set(userIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  const profileMap = new Map<string, SafeProfileSummary>();
  if (uniqueIds.length === 0) return profileMap;

  const includeRole = Boolean(options?.includeRole);
  const viewSelect = includeRole ? 'id, name, role:public_profile_type' : 'id, name';

  const viewRes = await supabase
    .from('public_profiles')
    .select(viewSelect)
    .in('id', uniqueIds);

  if (!viewRes.error && Array.isArray(viewRes.data)) {
    for (const row of viewRes.data) {
      if (row?.id) {
        profileMap.set(row.id, {
          id: row.id,
          name: row.name ?? null,
          ...(includeRole ? { role: row.role ?? null } : {}),
        });
      }
    }
    return profileMap;
  }

  const baseSelect = includeRole ? 'id, name, role' : 'id, name';
  const baseRes = await supabase
    .from('profiles')
    .select(baseSelect)
    .in('id', uniqueIds);

  if (!baseRes.error && Array.isArray(baseRes.data)) {
    for (const row of baseRes.data) {
      if (row?.id) {
        profileMap.set(row.id, {
          id: row.id,
          name: row.name ?? null,
          ...(includeRole ? { role: row.role ?? null } : {}),
        });
      }
    }
  }

  return profileMap;
}

/**
 * Attaches `profiles: { name }` to each poll and nested option votes from a pre-fetched profile map.
 */
export function attachProfilesToPolls<T extends Record<string, any>>(
  polls: T[],
  profileMap: Map<string, SafeProfileSummary>,
  options?: { includeRole?: boolean }
): Array<T & { profiles: { name: string | null; role?: string | null } | null; options?: any }> {
  const includeRole = Boolean(options?.includeRole);
  return (polls || []).map((poll) => {
    const author = poll?.created_by ? profileMap.get(poll.created_by) : null;
    const pollProfile = author
      ? includeRole
        ? { name: author.name, role: author.role ?? null }
        : { name: author.name }
      : poll?.profiles || null;

    const hydratedOptions = Array.isArray(poll?.options)
      ? poll.options.map((opt: any) => ({
          ...opt,
          votes: Array.isArray(opt?.votes)
            ? opt.votes.map((vote: any) => {
                const voter = vote?.user_id ? profileMap.get(vote.user_id) : null;
                return {
                  ...vote,
                  profiles: voter ? { name: voter.name } : vote?.profiles || null,
                };
              })
            : [],
        }))
      : poll?.options;

    return {
      ...poll,
      profiles: pollProfile,
      options: hydratedOptions,
    };
  });
}

export function collectPollUserIds(polls: any[]): string[] {
  const ids: string[] = [];
  for (const poll of polls || []) {
    if (poll?.created_by) ids.push(poll.created_by);
    for (const opt of poll?.options || []) {
      for (const vote of opt?.votes || []) {
        if (vote?.user_id) ids.push(vote.user_id);
      }
    }
  }
  return ids;
}

