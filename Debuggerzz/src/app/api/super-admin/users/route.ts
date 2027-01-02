import { requireSuperAdmin, assertNotSuperAdminTarget, canAssignRole, SUPER_ADMIN_EMAIL } from '@/lib/super-admin';
import { isSuperAdminRole, normalizeRole } from '@/lib/role-utils';
import { createAdminClient } from '@/lib/supabase/server';
import { logAuditAction } from '@/lib/audit-logger';
import { successResponse, errorResponse, withSafeApiHandler } from '@/lib/api-response';

const ALLOWED_SUPER_ADMIN_ROLES = new Set([
  'student',
  'instructor',
  'faculty',
  'teacher',
  'admin',
  'developer',
  'super_admin',
]);
const ALLOWED_USER_STATUSES = new Set(['active', 'pending', 'suspended', 'rejected', 'inactive']);
const SAFE_USER_COLUMNS =
  'id, email, full_name, role, status, institute_id, registration_number, branch, batch_year, avatar_url, xp, level, created_at, updated_at';

export const GET = withSafeApiHandler(async (request: Request) => {
  await requireSuperAdmin();

  const { searchParams } = new URL(request.url);
  const rawLimit = Number.parseInt(searchParams.get('limit') || '500', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(1000, Math.max(1, rawLimit)) : 500;
  const rawOffset = Number.parseInt(searchParams.get('offset') || '0', 10);
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  const adminSupabase = await createAdminClient();
  const { data: users, error } = await adminSupabase
    .from('profiles')
    .select(SAFE_USER_COLUMNS)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error('[super-admin/users GET] DB error:', error.message);
    return errorResponse('Failed to load users', 'DATABASE_ERROR', 500);
  }

  const sanitizedUsers = (users || []).map((u: any) => ({
    ...u,
    isPlatformOwner: u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase(),
  }));

  return successResponse({ users: sanitizedUsers });
});

export const PATCH = withSafeApiHandler(async (request: Request) => {
  const admin = await requireSuperAdmin();

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse('Invalid JSON payload', 'BAD_REQUEST', 400);
  }

  const { userId, targetEmail } = body;
  const rawRole = typeof body?.role === 'string' ? normalizeRole(body.role) : undefined;
  const rawStatus = typeof body?.status === 'string' ? normalizeRole(body.status) : undefined;

  if (!userId) {
    return errorResponse('Missing required parameter: userId', 'VALIDATION_ERROR', 400);
  }
  if (rawRole !== undefined && !ALLOWED_SUPER_ADMIN_ROLES.has(rawRole)) {
    return errorResponse('Invalid role value', 'VALIDATION_ERROR', 400);
  }
  if (rawStatus !== undefined && !ALLOWED_USER_STATUSES.has(rawStatus)) {
    return errorResponse('Invalid status value', 'VALIDATION_ERROR', 400);
  }
  if (rawRole === undefined && rawStatus === undefined) {
    return errorResponse('No valid update fields provided', 'VALIDATION_ERROR', 400);
  }

  // Immutability Guard: Reject modifying Platform Owner / Super Admin accounts
  if (targetEmail) {
    assertNotSuperAdminTarget(targetEmail, 'update role or status');
  }

  const adminSupabase = await createAdminClient();
  const { data: targetUser } = await adminSupabase.from('profiles').select('email, role, status').eq('id', userId).single();

  if (!targetUser) {
    return errorResponse('User not found', 'NOT_FOUND', 404);
  }
  if (targetUser.email) {
    assertNotSuperAdminTarget(targetUser.email, 'update role or status');
  }
  if (isSuperAdminRole(targetUser.role)) {
    return errorResponse('Only the Platform Owner can modify a super_admin account.', 'FORBIDDEN_SUPER_ADMIN_IMMUTABLE', 403);
  }

  // Role Escalation Guard
  if (rawRole !== undefined && !canAssignRole({ email: admin.email, role: admin.role }, rawRole)) {
    return errorResponse('Cannot assign SUPER_ADMIN role.', 'ROLE_ESCALATION_FORBIDDEN', 403);
  }

  const updates: Record<string, string> = {};
  if (rawRole !== undefined) updates.role = rawRole;
  if (rawStatus !== undefined) updates.status = rawStatus;

  const { data: updated, error: updateErr } = await adminSupabase
    .from('profiles')
    .update(updates)
    .eq('id', userId)
    .select(SAFE_USER_COLUMNS)
    .single();

  if (updateErr) {
    console.error('[super-admin/users PATCH] DB error:', updateErr.message);
    return errorResponse('Failed to update user', 'DATABASE_ERROR', 500);
  }

  await logAuditAction({
    actorId: admin.id,
    actorEmail: admin.email,
    action: 'UPDATE_USER_ROLE_STATUS',
    target: targetUser?.email || userId,
    oldValue: { role: targetUser?.role, status: targetUser?.status },
    newValue: updates,
  });

  return successResponse({ user: updated }, 'User updated successfully');
});

export const DELETE = withSafeApiHandler(async (request: Request) => {
  const admin = await requireSuperAdmin();

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get('userId');
  const targetEmail = searchParams.get('email');

  if (targetEmail) {
    assertNotSuperAdminTarget(targetEmail, 'delete');
  }

  if (!userId) {
    return errorResponse('Missing required parameter: userId', 'VALIDATION_ERROR', 400);
  }

  const adminSupabase = await createAdminClient();
  const { data: targetUser } = await adminSupabase.from('profiles').select('email, role').eq('id', userId).single();

  if (targetUser && targetUser.email) {
    assertNotSuperAdminTarget(targetUser.email, 'delete');
  }
  if (isSuperAdminRole(targetUser?.role)) {
    return errorResponse('Only the Platform Owner can delete a super_admin account.', 'FORBIDDEN_SUPER_ADMIN_IMMUTABLE', 403);
  }

  const { error: delErr } = await adminSupabase.from('profiles').delete().eq('id', userId);
  if (delErr) {
    return errorResponse(delErr.message, 'DATABASE_ERROR', 500);
  }

  await logAuditAction({
    actorId: admin.id,
    actorEmail: admin.email,
    action: 'DELETE_USER',
    target: targetUser?.email || userId,
    oldValue: targetUser,
    newValue: null,
  });

  return successResponse(null, 'User deleted successfully');
});
