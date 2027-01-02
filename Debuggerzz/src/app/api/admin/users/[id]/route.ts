import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { canAssignRole, isSuperAdmin, isSuperAdminEmail } from '@/lib/super-admin';
import { isAdminRole, isSuperAdminRole, normalizeRole } from '@/lib/role-utils';
import { logAuditAction } from '@/lib/audit-logger';

const ALLOWED_ASSIGNABLE_ROLES = new Set([
  'student',
  'instructor',
  'faculty',
  'teacher',
  'admin',
  'developer',
  'super_admin',
]);
const ALLOWED_USER_STATUSES = new Set(['active', 'pending', 'suspended', 'rejected', 'inactive']);
const SAFE_PROFILE_COLUMNS =
  'id, email, full_name, role, status, institute_id, created_at, updated_at, avatar_url, xp, level';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: targetUserId } = await params;
    const supabase = await createClient();
    const { data: { user }, error: userErr } = await supabase.auth.getUser();

    if (userErr || !user) {
      return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('role, status')
      .eq('id', user.id)
      .single();

    if (
      normalizeRole(profile?.status || '') !== 'active' ||
      (!isAdminRole(profile?.role) && !isSuperAdmin({ email: user.email, role: profile?.role }))
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const rawRole = typeof body?.role === 'string' ? normalizeRole(body.role) : undefined;
    const rawStatus = typeof body?.status === 'string' ? normalizeRole(body.status) : undefined;

    if (rawRole !== undefined && !ALLOWED_ASSIGNABLE_ROLES.has(rawRole)) {
      return NextResponse.json({ error: 'Invalid role specified.' }, { status: 400 });
    }
    if (rawStatus !== undefined && !ALLOWED_USER_STATUSES.has(rawStatus)) {
      return NextResponse.json({ error: 'Invalid status specified.' }, { status: 400 });
    }
    if (rawRole === undefined && rawStatus === undefined) {
      return NextResponse.json({ error: 'No valid update fields provided.' }, { status: 400 });
    }

    const adminSupabase = await createAdminClient();
    const { data: targetUser } = await adminSupabase
      .from('profiles')
      .select('email, role, status')
      .eq('id', targetUserId)
      .single();

    if (!targetUser) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    // IMMUTABILITY GUARD: Admin CANNOT modify Super Admin account (verified by email OR role)
    if (isSuperAdminEmail(targetUser?.email) || isSuperAdminRole(targetUser?.role)) {
      return NextResponse.json(
        { error: 'Only the Platform Owner can modify this account.' },
        { status: 403 }
      );
    }

    // ROLE ESCALATION GUARD: Admin CANNOT assign any Super Admin / Owner / Root Admin role
    if (rawRole !== undefined && !canAssignRole({ email: user.email, role: profile?.role }, rawRole)) {
      return NextResponse.json(
        { error: 'Admin cannot assign privileged platform owner roles.' },
        { status: 403 }
      );
    }

    const updates: Record<string, string> = {};
    if (rawRole !== undefined) updates.role = rawRole;
    if (rawStatus !== undefined) updates.status = rawStatus;

    const { data: updated, error: updateErr } = await adminSupabase
      .from('profiles')
      .update(updates)
      .eq('id', targetUserId)
      .select(SAFE_PROFILE_COLUMNS)
      .single();

    if (updateErr) {
      console.error('[admin/users/[id] PATCH] DB update failed:', updateErr.message);
      return NextResponse.json({ error: 'Failed to update user.' }, { status: 500 });
    }

    await logAuditAction({
      actorId: user.id,
      actorEmail: user.email || 'admin',
      action: 'ADMIN_UPDATE_USER',
      target: targetUser?.email || targetUserId,
      oldValue: { role: targetUser?.role, status: targetUser?.status },
      newValue: updates,
    });

    return NextResponse.json({ success: true, user: updated });
  } catch (err: any) {
    const status = err?.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    const message = status < 500 ? err.message : 'Server error';
    if (status >= 500) console.error('[admin/users/[id] PATCH] Error:', err);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: targetUserId } = await params;
    const supabase = await createClient();
    const { data: { user }, error: userErr } = await supabase.auth.getUser();

    if (userErr || !user) {
      return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
    }

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();

    if (!isAdminRole(profile?.role) && !isSuperAdmin({ email: user.email, role: profile?.role })) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const adminSupabase = await createAdminClient();
    const { data: targetUser } = await adminSupabase
      .from('profiles')
      .select('email, role')
      .eq('id', targetUserId)
      .single();

    // IMMUTABILITY GUARD: Admin CANNOT delete Super Admin account (verified by email OR role)
    if (isSuperAdminEmail(targetUser?.email) || isSuperAdminRole(targetUser?.role)) {
      return NextResponse.json(
        { error: 'Only the Platform Owner can modify this account.' },
        { status: 403 }
      );
    }

    const { error: delErr } = await adminSupabase.from('profiles').delete().eq('id', targetUserId);
    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    await logAuditAction({
      actorId: user.id,
      actorEmail: user.email || 'admin',
      action: 'ADMIN_DELETE_USER',
      target: targetUser?.email || targetUserId,
      oldValue: targetUser,
      newValue: null,
    });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    const status = err.status || 500;
    return NextResponse.json({ error: err.message || 'Server error' }, { status });
  }
}
