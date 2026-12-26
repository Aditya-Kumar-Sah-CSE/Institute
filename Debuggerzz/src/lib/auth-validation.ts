import { isAdminRole, normalizeRole } from '@/lib/role-utils';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 8+ chars, at least 1 lowercase, 1 uppercase, 1 digit, and 1 special character (any non-alphanumeric, non-whitespace)
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,}$/;

export const PASSWORD_REQUIREMENTS_TEXT =
  'Password must be at least 8 characters with uppercase, lowercase, a number, and a special character (e.g. !@#$%^&*_-).';

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

export function validatePasswordStrength(password: string): string | null {
  if (!password) return 'Password is required.';
  if (/\s/.test(password)) return 'Password must not contain spaces.';
  if (!PASSWORD_REGEX.test(password)) return PASSWORD_REQUIREMENTS_TEXT;
  return null;
}

/**
 * Validates that a post-auth redirect target is a safe relative internal path.
 * Rejects external URLs, protocol-relative URLs, backslashes, CRLF, and auth loop routes.
 */
export function sanitizeRedirectPath(raw: unknown, fallback = '/dashboard'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  if (trimmed.includes('\\') || /[\r\n\0]/.test(trimmed)) return fallback;

  const pathOnly = trimmed.split(/[?#]/)[0].toLowerCase();
  const blockedAuthPaths = ['/login', '/signup', '/verify-email', '/forgot-password', '/reset-password', '/api/auth/callback'];
  if (blockedAuthPaths.some((p) => pathOnly === p || pathOnly.startsWith(`${p}/`))) {
    return fallback;
  }

  return trimmed;
}

/**
 * Resolves the canonical home dashboard for a normalized DB profile role.
 * Never pass user-editable user_metadata.role into this function.
 */
export function getRoleHomePath(role?: unknown): string {
  const normalized = normalizeRole(role);
  if (isAdminRole(normalized)) return '/admin';
  if (normalized === 'instructor') return '/instructor';
  return '/dashboard';
}

/**
 * Routes where a client-side SIGNED_OUT event must NOT force-navigate to /login.
 */
export function isPublicClientPath(pathname: string | null | undefined): boolean {
  if (!pathname) return true;
  if (
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/verify-email' ||
    pathname === '/forgot-password' ||
    pathname === '/reset-password' ||
    pathname === '/apply-instructor' ||
    pathname === '/privacy' ||
    pathname === '/terms' ||
    pathname === '/pwa-start' ||
    pathname === '/swagger-docs'
  ) {
    return true;
  }
  return (
    pathname.startsWith('/share/') ||
    pathname.startsWith('/sheets/') ||
    pathname.startsWith('/verify/') ||
    pathname.startsWith('/verify-email')
  );
}

/**
 * Returns true only when Supabase Auth explicitly reports an invalid/expired/revoked session,
 * NOT for transient network failures, timeouts, or 5xx upstream outages.
 */
export function shouldClearAuthCookies(authError: any): boolean {
  if (!authError) return false;
  const status = typeof authError.status === 'number' ? authError.status : 0;
  const name = String(authError.name || '');
  const code = String(authError.code || '').toLowerCase();
  const message = String(authError.message || '').toLowerCase();

  // Never wipe cookies on network/upstream outages or retryable fetch errors
  if (name === 'AuthRetryableFetchError' || status >= 500 || status === 429) {
    return false;
  }
  if (
    message.includes('fetch failed') ||
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('econnreset')
  ) {
    return false;
  }

  const invalidCodes = new Set([
    'invalid_jwt',
    'bad_jwt',
    'refresh_token_not_found',
    'refresh_token_already_used',
    'session_not_found',
    'session_expired',
    'user_not_found',
    'user_banned',
    'invalid_grant',
  ]);
  if (invalidCodes.has(code)) return true;

  if (status === 400 || status === 401 || status === 403) return true;

  return (
    message.includes('invalid refresh token') ||
    message.includes('refresh token not found') ||
    message.includes('jwt expired') ||
    message.includes('invalid jwt') ||
    message.includes('session from session_id claim') ||
    message.includes('user from sub claim')
  );
}

/**
 * Maps Supabase Auth errors into safe, user-friendly messages without leaking internals.
 */
export function formatAuthError(error: any, context: 'login' | 'signup' | 'resend' | 'reset'): string {
  const raw = String(error?.message || '').trim();
  const lower = raw.toLowerCase();
  const status = typeof error?.status === 'number' ? error.status : 0;
  const code = String(error?.code || '').toLowerCase();

  if (status === 429 || lower.includes('rate limit') || code.includes('rate_limit')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (error?.name === 'AuthRetryableFetchError' || status >= 500 || raw === '{}' || lower.includes('fetch failed')) {
    return context === 'signup'
      ? 'Unable to complete sign up right now because the authentication or email service is temporarily unavailable. Please try again shortly.'
      : 'Authentication service is temporarily unavailable. Please try again shortly.';
  }

  if (context === 'login') {
    if (lower.includes('email not confirmed') || code === 'email_not_confirmed') {
      return 'Please check your email and click the confirmation link to sign in.';
    }
    if (lower.includes('invalid login credentials') || code === 'invalid_credentials') {
      return 'Invalid email or password. Please check your credentials and try again.';
    }
    if (lower.includes('banned') || code === 'user_banned') {
      return 'This account has been suspended. Please contact an administrator.';
    }
  }

  if (context === 'signup') {
    if (lower.includes('already registered') || lower.includes('already exists') || code === 'user_already_exists') {
      return 'An account with this email already exists. Please sign in or use Forgot Password.';
    }
    if (lower.includes('weak password') || lower.includes('password should')) {
      return PASSWORD_REQUIREMENTS_TEXT;
    }
  }

  return raw || 'Something went wrong. Please try again.';
}

