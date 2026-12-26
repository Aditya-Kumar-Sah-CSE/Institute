'use server';

import { createClient, createAdminClient, invalidateUserAuthCache } from '@/lib/supabase/server';
import { createClient as createSupabaseJsClient } from '@supabase/supabase-js';
import { isAdminRole, isInstructorRole, normalizeRole } from '@/lib/role-utils';
import {
  formatAuthError,
  getRoleHomePath,
  isValidEmail,
  normalizeEmail,
  sanitizeRedirectPath,
  validatePasswordStrength,
} from '@/lib/auth-validation';
import { redirect } from 'next/navigation';
import { getLevelFromXP } from '@/lib/utils';
import { checkRateLimit } from '@/lib/rate-limit';
import { revalidatePath } from 'next/cache';

function createImplicitAuthClient() {
  return createSupabaseJsClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        flowType: 'implicit',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    }
  );
}


function isAllowedOriginHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1') return true;
  if (h === 'debuggerzz.in' || h.endsWith('.debuggerzz.in')) return true;
  if (h === 'smartlearn.in' || h.endsWith('.smartlearn.in')) return true;
  if (h.endsWith('.vercel.app')) return true;

  const extra = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ];
  for (const item of extra) {
    const trimmed = (item || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      if (parsed.hostname.toLowerCase() === h) return true;
    } catch {
      // Skip malformed configured origin
    }
  }
  return false;
}

async function resolveSiteUrl(): Promise<string> {
  try {
    const { headers } = await import('next/headers');
    const hdrs = await headers();
    const origin = hdrs.get('origin');
    if (origin && /^https?:\/\//i.test(origin)) {
      try {
        const parsed = new URL(origin);
        if (isAllowedOriginHost(parsed.hostname)) {
          return parsed.origin.replace(/\/$/, '');
        }
      } catch {
        // Ignore invalid Origin header
      }
    }
    const rawHost = hdrs.get('x-forwarded-host') || hdrs.get('host');
    if (rawHost) {
      const host = rawHost.split(',')[0].trim();
      const hostWithoutPort = host.split(':')[0];
      if (isAllowedOriginHost(hostWithoutPort)) {
        const proto = hdrs.get('x-forwarded-proto')?.split(',')[0].trim() ||
          (hostWithoutPort === 'localhost' || hostWithoutPort === '127.0.0.1' ? 'http' : 'https');
        return `${proto}://${host}`.replace(/\/$/, '');
      }
    }
  } catch {
    // Fallback to env when called outside request header context
  }
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export async function signUp(formData: FormData) {
  const name = String(formData.get('name') || '').trim();
  const email = normalizeEmail(formData.get('email'));
  const password = String(formData.get('password') || '');
  const institute_id = String(formData.get('institute_id') || formData.get('institution_id') || '').trim();
  const graduation_period = String(formData.get('graduation_period') || '').trim();

  if (!name || !email || !password) {
    return { error: 'Name, email and password are required.' };
  }
  if (name.length < 2 || name.length > 100) {
    return { error: 'Please enter a valid full name (2–100 characters).' };
  }
  if (!isValidEmail(email)) {
    return { error: 'Please enter a valid email address.' };
  }

  // Rate limit: 5 signups per email per 10 minutes
  const rl = checkRateLimit(`signUp:${email}`, 5, 600000);
  if (!rl.success) return { error: rl.error };

  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    return { error: passwordErr };
  }

  const isDev = process.env.NODE_ENV === 'development';

  if (isDev) {
    // Local dev: bypass SMTP and auto-confirm using admin client
    const adminSupabase = await createAdminClient();
    const { data: created, error: adminAuthError } = await adminSupabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name, institute_id: institute_id || undefined, graduation_period: graduation_period || undefined },
    });

    if (adminAuthError) {
      return { error: formatAuthError(adminAuthError, 'signup') };
    }

    // Ensure optional academic/tenant metadata is stored even when DB trigger omits those fields
    if (created?.user?.id && (institute_id || graduation_period)) {
      const profilePatch: Record<string, string> = {};
      if (institute_id) profilePatch.institute_id = institute_id;
      if (graduation_period) profilePatch.graduation_period = graduation_period;
      await adminSupabase.from('profiles').update(profilePatch).eq('id', created.user.id);
    }

    return {
      redirectTo: '/login?message=' + encodeURIComponent('Account created successfully. Please sign in.'),
    };
  } else {
    // Production: standard signup flow requiring email confirmation (implicit flow works across devices/browsers without PKCE verifier cookies)
    const siteUrl = await resolveSiteUrl();
    const implicitAuth = createImplicitAuthClient();

    const { data, error } = await implicitAuth.auth.signUp({
      email,
      password,
      options: {
        data: { name, institute_id: institute_id || undefined, graduation_period: graduation_period || undefined },
        emailRedirectTo: `${siteUrl}/verify-email`,
      },
    });

    if (error) {
      return { error: formatAuthError(error, 'signup') };
    }

    // Supabase returns an empty identities array (without error) and sends NO email if the user already exists
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return {
        error: 'An account with this email already exists. Please sign in or use Forgot Password.',
      };
    }

    // Profile creation is handled automatically by the Supabase database trigger 'handle_new_user'
    return {
      redirectTo: `/verify-email?email=${encodeURIComponent(email)}`,
    };
  }
}

export async function resendVerificationEmail(email: string) {
  if (!email || typeof email !== 'string') {
    return { error: 'Please enter a valid email address.' };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    return { error: 'Please enter a valid email address.' };
  }

  // 1. Global daily quota protection (250 resends/day globally to protect Brevo daily quota)
  const globalRl = checkRateLimit('resend_global_daily', 250, 86400000);
  if (!globalRl.success) {
    return { error: 'Email service temporarily unavailable. Please try again later.' };
  }

  // 2. Per-email 60-second cooldown
  const cooldownRl = checkRateLimit(`resend_cooldown:${normalizedEmail}`, 1, 60000);
  if (!cooldownRl.success) {
    const secs = cooldownRl.retryAfterSeconds || 60;
    return { error: `Please wait ${secs} seconds before requesting another email.` };
  }

  // 3. Per-email 1-hour limit (max 5 resends / hour)
  const hourlyRl = checkRateLimit(`resend_hourly:${normalizedEmail}`, 5, 3600000);
  if (!hourlyRl.success) {
    return { error: 'Too many requests. Please try again later.' };
  }

  const db = process.env.SUPABASE_SERVICE_ROLE_KEY
    ? await createAdminClient()
    : await createClient();

  // 4. Check if account is already verified in profiles
  const { data: profile } = await db
    .from('profiles')
    .select('is_verified')
    .eq('email', normalizedEmail)
    .maybeSingle();

  if (profile?.is_verified) {
    return {
      error: 'This email is already verified! Please go to Sign In.',
    };
  }

  // 5. Trigger Supabase Auth resend email (uses Supabase Custom SMTP -> Brevo, implicit flow works across devices)
  const siteUrl = await resolveSiteUrl();
  const implicitAuth = createImplicitAuthClient();
  const { error } = await implicitAuth.auth.resend({
    type: 'signup',
    email: normalizedEmail,
    options: {
      emailRedirectTo: `${siteUrl}/verify-email`,
    },
  });

  if (error) {
    if (error.status === 429 || error.message?.toLowerCase().includes('rate limit')) {
      return { error: 'Please wait a minute before requesting another verification email.' };
    }
    console.error('[resendVerificationEmail] Supabase resend error:', error.message);
    return {
      error: error.message || 'Could not send verification email. Please check SMTP settings or try again.',
    };
  }

  return {
    success: true,
    message: 'Verification email sent successfully. Please check your inbox or spam folder.',
  };
}

export async function signIn(formData: FormData) {
  const supabase = await createClient();

  const email = normalizeEmail(formData.get('email'));
  const password = String(formData.get('password') || '');
  const requestedNext = formData.get('next');

  if (!email || !password) {
    return { error: 'Email and password are required.' };
  }
  if (!isValidEmail(email)) {
    return { error: 'Please enter a valid email address.' };
  }

  // Rate limit: 10 login attempts per email per 5 minutes
  const rl = checkRateLimit(`signIn:${email}`, 10, 300000);
  if (!rl.success) return { error: rl.error };

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    return { error: formatAuthError(error, 'login') };
  }

  let role = 'student';
  let status = 'active';
  if (data.user) {
    const updatePayload: Record<string, any> = {
      last_login_at: new Date().toISOString(),
    };
    if (data.user.email_confirmed_at) {
      updatePayload.is_verified = true;
    }

    let profile: { role?: string | null; status?: string | null } | null = null;
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const adminSupabase = await createAdminClient();
        const { data: updated } = await adminSupabase
          .from('profiles')
          .update(updatePayload)
          .eq('id', data.user.id)
          .select('role, status')
          .maybeSingle();
        if (updated) profile = updated;
      } catch (err) {
        console.error('[signIn] Admin client error:', err);
      }
    }

    if (!profile) {
      try {
        const { data: updated } = await supabase
          .from('profiles')
          .update(updatePayload)
          .eq('id', data.user.id)
          .select('role, status')
          .maybeSingle();
        if (updated) profile = updated;
      } catch (err) {
        console.error('[signIn] User client error:', err);
      }
    }

    // Never fall back to user-editable user_metadata.role
    role = normalizeRole(profile?.role || 'student');
    status = normalizeRole(profile?.status || 'active');

    if (status === 'suspended') {
      await supabase.auth.signOut().catch(() => {});
      return { error: 'Your account has been suspended. Please contact an administrator.' };
    }
  }

  const roleHome = getRoleHomePath(role);
  const candidateNext = sanitizeRedirectPath(requestedNext, roleHome);
  const nextPathOnly = candidateNext.split(/[?#]/)[0];
  let redirectUrl = candidateNext;

  if (nextPathOnly.startsWith('/admin') && !isAdminRole(role)) {
    redirectUrl = roleHome;
  } else if (nextPathOnly.startsWith('/super-admin') && role !== 'super_admin' && role !== 'superadmin' && role !== 'platform_owner' && role !== 'root_admin') {
    redirectUrl = roleHome;
  } else if (nextPathOnly.startsWith('/instructor') && !isInstructorRole(role)) {
    redirectUrl = roleHome;
  }

  invalidateUserAuthCache();
  revalidatePath('/', 'layout');
  return { redirectTo: redirectUrl };
}

export async function signOut() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch (error) {
    console.error('Supabase signout error:', error);
  }

  try {
    const { cookies } = await import('next/headers');
    const cookieStore = await cookies();
    const allCookies = cookieStore.getAll();
    invalidateUserAuthCache(allCookies);
    for (const cookie of allCookies) {
      if (cookie.name.startsWith('sb-') || cookie.name.includes('supabase') || cookie.name.includes('auth-token')) {
        cookieStore.delete(cookie.name);
      }
    }
  } catch (error) {
    console.error('Error clearing cookies:', error);
  }

  revalidatePath('/', 'layout');
  redirect('/');
}

export async function resetPasswordRequest(formData: FormData) {
  const rawEmail = formData.get('email') as string;
  const email = rawEmail?.trim().toLowerCase();

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!email || !emailRegex.test(email)) {
    return { error: 'Please enter a valid email address.' };
  }

  // Uniform IP + email + global rate limiting BEFORE calling Supabase (prevents enumeration oracles & protects SMTP quota)
  let clientIp = 'unknown';
  try {
    const { headers } = await import('next/headers');
    const hdrs = await headers();
    const forwarded = hdrs.get('x-forwarded-for');
    clientIp = (forwarded ? forwarded.split(',')[0] : hdrs.get('x-real-ip') || 'unknown').trim();
  } catch {
    // Ignore outside request header context
  }

  const globalRl = checkRateLimit('reset_global_daily', 200, 86400000);
  if (!globalRl.success) {
    return { error: 'Password reset is temporarily unavailable. Please try again later.' };
  }

  const ipRl = checkRateLimit(`reset_ip:${clientIp}`, 5, 300000);
  if (!ipRl.success) {
    return { error: 'Too many requests. Please try again in a few minutes.' };
  }

  const emailRl = checkRateLimit(`reset_email:${email}`, 1, 60000);
  if (!emailRl.success) {
    const secs = emailRl.retryAfterSeconds || 60;
    return { error: `Please wait ${secs} seconds before requesting another reset email.` };
  }

  const siteUrl = await resolveSiteUrl();
  const implicitAuth = createImplicitAuthClient();
  const { error } = await implicitAuth.auth.resetPasswordForEmail(email, {
    redirectTo: `${siteUrl}/reset-password`,
  });

  if (error) {
    // Log internally only — always return a uniform response to prevent user enumeration
    console.warn('[resetPasswordRequest] Supabase reset warning:', error.message);
  }

  return {
    success: true,
    message:
      'If an account is registered with this email, a password reset link has been sent. Please check your inbox and spam folder.',
  };
}

export async function updatePassword(formData: FormData) {
  const supabase = await createClient();
  const password = String(formData.get('password') || '');

  const passwordErr = validatePasswordStrength(password);
  if (passwordErr) {
    return { error: passwordErr };
  }

  const { data: { user: currentUser }, error: sessionErr } = await supabase.auth.getUser();
  if (sessionErr || !currentUser) {
    return { error: 'Your password reset session has expired. Please request a new reset link.' };
  }

  const { error } = await supabase.auth.updateUser({
    password,
  });

  if (error) {
    return { error: formatAuthError(error, 'reset') };
  }

  try {
    await supabase.from('notifications').insert({
      user_id: currentUser.id,
      type: 'system',
      message: 'Your password was successfully updated.',
      link: '/profile',
    });
  } catch {
    // Non-fatal
  }

  invalidateUserAuthCache();
  return {
    redirectTo: '/login?message=' + encodeURIComponent('Password updated successfully. Please sign in with your new password.'),
  };
}

export async function getLoginConfig() {
  try {
    const { getCurrentTenant } = await import('@/lib/tenant');
    const supabase = await createClient();
    
    // Add timeout to database operations to prevent infinite pending state
    const tenantPromise = getCurrentTenant();
    const settingsPromise = supabase.from('company_settings').select('company_name, logo_url').maybeSingle();
    
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Database timeout')), 8000)
    );
    
    const [tenant, { data: settings }] = await Promise.race([
      Promise.all([tenantPromise, settingsPromise]),
      timeoutPromise
    ]) as [any, { data: any }];

    return {
      companyName: tenant?.name || settings?.company_name || null,
      logoUrl: tenant?.logo || settings?.logo_url || null,
      tenantId: tenant?.id || null,
    };
  } catch (err) {
    console.error('Error fetching login config:', err);
    return {
      companyName: null,
      logoUrl: null,
      tenantId: null,
    };
  }
}

export async function getProfile() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  return profile;
}

export async function awardXP(userId: string, amount: number, action: string, sourceType?: string, sourceId?: string) {
  const supabase = await createAdminClient();
  const safeAmount = Math.max(0, Math.floor(Number(amount) || 0));

  // Fire-and-forget log + atomic SQL XP increment via RPC in parallel
  const [, rpcRes] = await Promise.all([
    supabase.from('xp_log').insert({
      user_id: userId,
      xp_amount: safeAmount,
      action,
      source_type: sourceType,
      source_id: sourceId,
    }),
    supabase.rpc('increment_profile_xp', { p_user_id: userId, p_amount: safeAmount }),
  ]);

  let newXP: number | null = typeof rpcRes.data === 'number' ? rpcRes.data : null;

  if (newXP === null) {
    const { data: freshProfile } = await supabase
      .from('profiles')
      .select('xp')
      .eq('id', userId)
      .single();
    if (!freshProfile) return;
    const fallbackXP: number = Number(freshProfile.xp || 0) + safeAmount;
    const retryLevel = getLevelFromXP(fallbackXP);
    await supabase
      .from('profiles')
      .update({ xp: fallbackXP, level: retryLevel, last_active_at: new Date().toISOString() })
      .eq('id', userId);
    return { newXP: fallbackXP, newLevel: retryLevel };
  }

  const resolvedXP: number = newXP;
  const newLevel = getLevelFromXP(resolvedXP);
  // Keep profile.level synced cleanly without blocking caller if level changed
  supabase
    .from('profiles')
    .update({ level: newLevel })
    .eq('id', userId)
    .neq('level', newLevel)
    .then(() => {});

  return { newXP: resolvedXP, newLevel };
}

export async function updateAvatarUrl(userId: string, avatarUrl: string) {
  const supabase = await createClient();

  // Fetch the old avatar to clean it up from storage
  const { data: profile } = await supabase.from('profiles').select('avatar_url').eq('id', userId).single();
  if (profile?.avatar_url && profile.avatar_url !== avatarUrl) {
    const match = profile.avatar_url.match(/\/object\/public\/avatars\/(.+)$/);
    if (match) {
      await supabase.storage.from('avatars').remove([match[1]]);
    }
  }

  const { error } = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl })
    .eq('id', userId);

  if (error) {
    return { error: error.message };
  }

  return { success: true };
}

export async function updateLinkedinUrl(userId: string, linkedinUrl: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('profiles')
    .update({ linkedin_url: linkedinUrl })
    .eq('id', userId);

  if (error) {
    return { error: error.message };
  }
  
  // Award XP for connecting LinkedIn if it's not null/empty
  if (linkedinUrl) {
    // Check if they already got XP for this to avoid infinite XP farming
    const { count } = await supabase
      .from('xp_log')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('action', 'Connected LinkedIn Profile');
      
    if (count === 0) {
      await awardXP(userId, 50, 'Connected LinkedIn Profile', 'integration', 'linkedin');
    }
  }

  return { success: true };
}

export async function updateSocialLinks(userId: string, socialLinks: Record<string, string>) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('profiles')
    .update({ social_links: socialLinks })
    .eq('id', userId);

  if (error) {
    return { error: error.message };
  }

  // Award XP for adding social links if they have any
  const countLinks = Object.keys(socialLinks).length;
  if (countLinks > 0) {
    const { count } = await supabase
      .from('xp_log')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('action', 'Added Social Profile Links');
      
    if (count === 0) {
      await awardXP(userId, 50, 'Added Social Profile Links', 'integration', 'social_links');
    }
  }

  return { success: true };
}

export async function updateAcademicInfo(
  userId: string, 
  data: { graduation_period?: string, cgpa?: number, sgpa?: Record<string, number> }
) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('profiles')
    .update({ 
      graduation_period: data.graduation_period,
      cgpa: data.cgpa,
      sgpa: data.sgpa
    })
    .eq('id', userId);

  if (error) {
    return { error: error.message };
  }

  return { success: true };
}

export async function updateProfessionalInfo(
  userId: string,
  data: {
    experience_years?: number | null;
    phd_details?: string | null;
    mtech_details?: string | null;
    btech_details?: string | null;
  }
) {
  const supabase = await createClient();

  const professional_details = {
    experience_years: data.experience_years,
    phd_details: data.phd_details,
    mtech_details: data.mtech_details,
    btech_details: data.btech_details,
  };

  const { error } = await supabase
    .from('profiles')
    .update({ 
      professional_details 
    })
    .eq('id', userId);

  if (error) {
    return { error: error.message };
  }

  return { success: true };
}

export async function uploadAvatarToServer(formData: FormData) {
  const supabaseAdmin = await createAdminClient();
  const supabase = await createClient();
  
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Unauthorized' };

  const file = formData.get('file') as File;
  if (!file || file.size === 0) return { error: 'No file provided' };

  const { uploadSingleFileWithFallback } = await import('@/lib/storage-service');

  const fileExt = file.name.split('.').pop() || 'jpg';
  const filename = `avatar_${Date.now()}.${fileExt}`;

  const uploadResult = await uploadSingleFileWithFallback({
    file,
    filename,
    mimeType: file.type || 'image/jpeg',
    bucketName: 'avatars',
    pathPrefix: user.id,
    category: 'Profile Image',
    userId: user.id,
    supabaseClient: supabaseAdmin,
  });

  if (!uploadResult.success || !uploadResult.url) {
    return { error: uploadResult.error || 'Avatar upload failed' };
  }

  const publicUrl = uploadResult.url;

  // Clean up old avatar from Supabase Storage (only if it's a Supabase URL)
  const { data: profile } = await supabaseAdmin.from('profiles').select('avatar_url').eq('id', user.id).single();
  if (profile?.avatar_url && profile.avatar_url !== publicUrl) {
    const match = profile.avatar_url.match(/\/object\/public\/avatars\/(.+)$/);
    if (match) {
      await supabaseAdmin.storage.from('avatars').remove([match[1]]);
    }
  }

  // Update Profile
  const { error: dbError } = await supabaseAdmin
    .from('profiles')
    .update({ avatar_url: publicUrl })
    .eq('id', user.id);

  if (dbError) return { error: dbError.message };

  return { success: true, publicUrl, provider: uploadResult.provider };
}

