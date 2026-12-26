import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { sanitizeRedirectPath } from '@/lib/auth-validation';

async function markProfileVerified(userId: string) {
  const payload = {
    is_verified: true,
    last_login_at: new Date().toISOString(),
  };

  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const adminClient = await createAdminClient();
      const { error } = await adminClient.from('profiles').update(payload).eq('id', userId);
      if (!error) return;
    } catch {
      // Fallback safely to caller session client when service role is unavailable
    }
  }

  const supabase = await createClient();
  await supabase.from('profiles').update(payload).eq('id', userId);
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const token_hash = searchParams.get('token_hash');
  const type = searchParams.get('type') as 'signup' | 'email' | 'recovery' | 'invite' | 'magiclink' | 'email_change' | null;
  const errorParam = searchParams.get('error');
  const errorCode = searchParams.get('error_code');
  const errorDesc = searchParams.get('error_description');

  const next = searchParams.get('next');
  const redirectTo = searchParams.get('redirect_to') ?? next ?? '/dashboard';
  // Only classify as password recovery when the link or target actually indicates recovery
  const isRecoveryFlow = type === 'recovery' || redirectTo.includes('/reset-password');

  if (errorParam || errorCode) {
    const errorMsg = errorDesc || errorParam || 'Link is invalid or has expired.';
    const targetPath = isRecoveryFlow ? '/reset-password' : '/verify-email';
    const codeParam = errorCode ? `&error_code=${encodeURIComponent(errorCode)}` : '';
    return NextResponse.redirect(`${origin}${targetPath}?error=${encodeURIComponent(errorMsg)}${codeParam}`);
  }

  const safeRedirect = isRecoveryFlow
    ? '/reset-password'
    : sanitizeRedirectPath(redirectTo, '/dashboard');

  if (token_hash && type) {
    const supabase = await createClient();
    const { data: verifyData, error } = await supabase.auth.verifyOtp({ token_hash, type });
    if (!error) {
      if (verifyData.user?.email_confirmed_at || verifyData.user) {
        await markProfileVerified(verifyData.user.id);
      }
      return NextResponse.redirect(`${origin}${safeRedirect}`);
    }
  } else if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.session && data.user) {
      if (data.user.email_confirmed_at) {
        await markProfileVerified(data.user.id);
      }

      const connectDrive = searchParams.get('connect_drive') === 'true';
      const providerToken = data.session.provider_token;
      const providerRefreshToken = data.session.provider_refresh_token;

      if ((connectDrive || providerToken) && providerToken) {
        try {
          const { initializeUserDriveStorage } = await import('@/features/profile/actions/google-drive');
          await initializeUserDriveStorage(
            data.user.id,
            providerToken,
            providerRefreshToken,
            data.user.email
          );
        } catch (e) {
          console.error('Failed to initialize Google Drive storage on callback:', e);
        }
      }

      return NextResponse.redirect(`${origin}${safeRedirect}`);
    } else if (error) {
      const lowerMsg = error.message?.toLowerCase() || '';
      const isPkceMismatch = lowerMsg.includes('pkce') || lowerMsg.includes('code verifier');
      if (isPkceMismatch && !isRecoveryFlow) {
        return NextResponse.redirect(`${origin}/verify-email?pkce_hint=1`);
      }
      const isExpiredOrInvalid = lowerMsg.includes('expired') || lowerMsg.includes('invalid');
      const errorMsg = isPkceMismatch
        ? 'This reset link was opened in a different browser or app. Please request a fresh reset link below.'
        : isExpiredOrInvalid
        ? isRecoveryFlow
          ? 'Password reset link has expired or is invalid. Please request a new reset link.'
          : 'Verification link has expired or is invalid. Please request a new link below.'
        : error.message;
      const targetPath = isRecoveryFlow ? '/reset-password' : '/verify-email';
      return NextResponse.redirect(`${origin}${targetPath}?error=${encodeURIComponent(errorMsg)}&error_code=otp_expired`);
    }
  }

  const fallbackTarget = isRecoveryFlow ? '/reset-password' : '/verify-email';
  const fallbackMsg = isRecoveryFlow
    ? 'Password reset link has expired or is invalid. Please request a new reset link.'
    : 'Verification link has expired or is invalid. Please request a new link below.';
  return NextResponse.redirect(`${origin}${fallbackTarget}?error=${encodeURIComponent(fallbackMsg)}&error_code=otp_expired`);
}
