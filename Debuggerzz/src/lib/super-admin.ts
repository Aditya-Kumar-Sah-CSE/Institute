import { isAdminRole, normalizeRole } from './role-utils';

export const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || '').trim();
export const SUPER_ADMIN_ROLE = 'super_admin';

export interface UserAuthContext {
  id?: string;
  email?: string | null;
  role?: string | null;
  [key: string]: any;
}

/**
 * Server-side authorization check for Super Admin.
 * Verifies email matches SUPER_ADMIN_EMAIL OR user has super_admin / platform_owner role.
 */
export function isSuperAdmin(user?: UserAuthContext | null): boolean {
  if (!user) return false;
  const targetEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const normalizedEmail = user.email ? user.email.trim().toLowerCase() : '';
  const normalizedRole = normalizeRole(user.role);

  if (targetEmail && normalizedEmail && normalizedEmail === targetEmail) return true;
  if (normalizedRole === 'super_admin' || normalizedRole === 'superadmin' || normalizedRole === 'platform_owner' || normalizedRole === 'root_admin') return true;

  return false;
}

/**
 * Checks if an email address belongs to the immutable platform owner.
 */
export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const targetEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!targetEmail) return false;
  return email.trim().toLowerCase() === targetEmail;
}

/**
 * Immutability Guard: Asserts that a target account is NOT the Super Admin.
 * Throws a 403 error if an operation attempts to modify, demote, suspend, or delete the platform owner.
 */
export function assertNotSuperAdminTarget(targetEmail?: string | null, actionDescription = 'modify'): void {
  if (isSuperAdminEmail(targetEmail)) {
    const error: any = new Error('Only the Platform Owner can modify this account.');
    error.status = 403;
    error.code = 'FORBIDDEN_SUPER_ADMIN_IMMUTABLE';
    throw error;
  }
}

/**
 * Role Escalation Guard: Prevents assigning SUPER_ADMIN role through normal UI/API operations.
 */
export function canAssignRole(callerUser: UserAuthContext | null, targetRole: string): boolean {
  const normalizedTargetRole = normalizeRole(targetRole);
  if (normalizedTargetRole === SUPER_ADMIN_ROLE || normalizedTargetRole === 'superadmin') {
    // Only the existing Super Admin caller can manage super admin privileges.
    return isSuperAdmin(callerUser);
  }
  return true;
}

/**
 * Returns a standardized Super Admin metadata object.
 */
export function getSuperAdminMetadata() {
  return {
    email: SUPER_ADMIN_EMAIL,
    role: SUPER_ADMIN_ROLE,
    title: 'Platform Owner & Root Admin',
    isImmutable: true,
  };
}

export interface AdminGuardDeps {
  getAuthUser?: () => Promise<{
    user: { id: string; email?: string | null; [key: string]: any } | null;
    error?: any;
  }>;
  getProfile?: (
    userId: string
  ) => Promise<{ role?: string | null; status?: string | null } | null>;
}

async function resolveActiveAdminContext(
  requiredScope: 'super_admin' | 'admin',
  deps?: AdminGuardDeps
) {
  let user: { id: string; email?: string | null; [key: string]: any } | null = null;
  let authError: any = null;

  if (deps?.getAuthUser) {
    const res = await deps.getAuthUser();
    user = res.user;
    authError = res.error ?? null;
  } else {
    const { createClient } = await import('@/lib/supabase/server');
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    user = data?.user ?? null;
    authError = error ?? null;
  }

  if (authError || !user) {
    const err: any = new Error('Authentication required.');
    err.status = 401;
    err.code = 'UNAUTHENTICATED';
    throw err;
  }

  // Fail closed: profile lookup must succeed and return status='active', even for SUPER_ADMIN_EMAIL.
  let profile: { role?: string | null; status?: string | null } | null = null;
  try {
    if (deps?.getProfile) {
      profile = await deps.getProfile(user.id);
    } else {
      const { createAdminClient } = await import('@/lib/supabase/server');
      const adminSupabase = await createAdminClient();
      const { data, error: profileError } = await adminSupabase
        .from('profiles')
        .select('role, status')
        .eq('id', user.id)
        .maybeSingle();
      if (profileError) {
        throw profileError;
      }
      profile = data;
    }
  } catch (e) {
    console.warn(
      `[${requiredScope === 'super_admin' ? 'requireSuperAdmin' : 'requireAdmin'}] Could not query profiles table:`,
      e
    );
    const err: any = new Error('Unable to verify user authorization status.');
    err.status = 503;
    err.code = 'PROFILE_LOOKUP_FAILED';
    throw err;
  }

  if (!profile) {
    const err: any = new Error('User profile not found.');
    err.status = 403;
    err.code = 'PROFILE_NOT_FOUND';
    throw err;
  }

  const normalizedStatus = normalizeRole(profile.status);
  if (normalizedStatus !== 'active') {
    const err: any = new Error('User account is not active.');
    err.status = 403;
    err.code = 'ACCOUNT_INACTIVE';
    throw err;
  }

  const userRole = normalizeRole(profile.role || 'student');
  const superAuthorized = isSuperAdmin({ email: user.email, role: userRole });

  if (requiredScope === 'super_admin') {
    if (!superAuthorized) {
      const err: any = new Error(
        'Super Admin access required. Only the Platform Owner can access this resource.'
      );
      err.status = 403;
      err.code = 'FORBIDDEN_SUPER_ADMIN_ONLY';
      throw err;
    }
  } else if (!isAdminRole(userRole) && !superAuthorized) {
    const err: any = new Error('Admin access required.');
    err.status = 403;
    err.code = 'FORBIDDEN_ADMIN_ONLY';
    throw err;
  }

  return {
    user,
    email: user.email!,
    id: user.id,
    role: userRole,
    status: normalizedStatus,
  };
}

/**
 * Server-side security guard that enforces Super Admin authorization for server actions and API routes.
 * Throws a formatted error object with status 401/403/503 if unauthorized or unverified.
 */
export async function requireSuperAdmin(deps?: AdminGuardDeps) {
  return resolveActiveAdminContext('super_admin', deps);
}

/**
 * Server-side security guard that enforces Admin-or-above authorization.
 * Accepts active admin, developer, super_admin, platform_owner roles.
 */
export async function requireAdmin(deps?: AdminGuardDeps) {
  return resolveActiveAdminContext('admin', deps);
}
