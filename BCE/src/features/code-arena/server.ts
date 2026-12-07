import { cache } from 'react';
import { createClient, getUser } from '@/lib/supabase/server';
import { canCreateLearningContent, normalizeRole } from '@/lib/role-utils';
import { isSuperAdmin } from '@/lib/super-admin';

export const SHEET_MASTER_CREATOR_EMAIL = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();

export function canManageSheet(
  actor: {
    user?: { id?: string | null; email?: string | null } | null;
    isInstructor?: boolean;
  },
  sheetCreatedBy?: string | null
): boolean {
  return Boolean(
    actor.isInstructor ||
      isSuperAdmin({ email: actor.user?.email }) ||
      (sheetCreatedBy && actor.user?.id && actor.user.id === sheetCreatedBy)
  );
}

export const getCodeArenaActor = cache(async () => {
  const [supabase, user] = await Promise.all([createClient(), getUser()]);
  if (!user) return { supabase, user: null, profile: null, isInstructor: false };
  const { data: profile } = await supabase.from('profiles').select('id, role, status, graduation_period, institution_id').eq('id', user.id).single();
  const role = normalizeRole(profile?.role);
  return {
    supabase,
    user,
    profile,
    isInstructor: canCreateLearningContent(role, profile?.status) || isSuperAdmin({ email: user.email, role })
  };
});

export function slugifyProblem(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 100);
}

export async function getOptionalAdminClient() {
  try {
    const { createAdminClient } = await import('@/lib/supabase/server');
    return await createAdminClient();
  } catch {
    return null;
  }
}

export { shouldRetryWithAdminClient, sanitizeBattleForViewer } from './lib/battleService';

/**
 * Authorizes battle creator or explicitly granted battle administrators (`coding_battle_admins`).
 * Normal participants and unrelated instructors do not automatically receive host-only permissions.
 */
export async function isExplicitBattleHostOrAdmin(params: {
  client: any;
  battle: { id: string; created_by?: string | null } | null | undefined;
  userId?: string | null;
}): Promise<boolean> {
  const { client, battle, userId } = params;
  if (!battle || !userId) return false;
  if (battle.created_by === userId) return true;

  try {
    const { data, error } = await client
      .from('coding_battle_admins')
      .select('user_id')
      .eq('battle_id', battle.id)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      // Gracefully ignore when Migration 157 is not yet applied
      return false;
    }
    return Boolean(data?.user_id);
  } catch {
    return false;
  }
}

export async function publishBattleProblems(params: {
  supabase: any;
  adminClient?: any;
  problemIds: string[];
}): Promise<void> {
  const uniqueIds = Array.from(new Set(params.problemIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const adminClient = params.adminClient ?? (await getOptionalAdminClient());
  const client = adminClient || params.supabase;
  const { error } = await client
    .from('coding_problems')
    .update({ is_published: true })
    .in('id', uniqueIds)
    .eq('is_published', false);

  if (error && client !== params.supabase) {
    await params.supabase
      .from('coding_problems')
      .update({ is_published: true })
      .in('id', uniqueIds)
      .eq('is_published', false);
  }
}
