'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { signIn, resendVerificationEmail } from '@/features/auth/actions/auth';
import { createClient } from '@/lib/supabase/client';
import { isValidEmail, normalizeEmail, sanitizeRedirectPath } from '@/lib/auth-validation';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { Mail, Lock, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { isOptimizableImageUrl, resolvePlatformBrandName, sanitizeClubPhotoUrl } from '@/lib/club-utils';
import './AuthForms.css';

interface LoginFormProps {
  companyName?: string;
  logoUrl?: string;
  baseUrl?: string;
}

export default function LoginForm({ companyName, logoUrl, baseUrl }: LoginFormProps) {
  const brandName = companyName ? resolvePlatformBrandName(companyName) : undefined;
  const resolvedLogoUrl = sanitizeClubPhotoUrl(logoUrl, 256);
  const searchParams = useSearchParams();
  const message = searchParams.get('message');
  const urlError = searchParams.get('error');
  const nextParam = searchParams.get('next');
  const safeNext = nextParam ? sanitizeRedirectPath(nextParam, '') : '';

  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [isLoading, setIsLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const router = useRouter();
  const pathname = usePathname();
  const supabase = React.useMemo(() => createClient(), []);

  const [formData, setFormData] = useState({ email: '', password: '' });
  const redirectingRef = useRef(false);
  const submittingRef = useRef(false);
  const submitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const redirectResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (urlError) {
      setError(urlError);
    }
  }, [urlError]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Verify existing session with the Auth server (getUser), NOT getSession(),
  // to prevent infinite redirect loops when cookies hold an expired or revoked token.
  useEffect(() => {
    let cancelled = false;

    const hasAuthCookie =
      typeof document !== 'undefined' && /(?:^|;\s*)(?:sb-|supabase-)/.test(document.cookie || '');
    if (!hasAuthCookie) {
      return () => {
        if (submitTimeoutRef.current) clearTimeout(submitTimeoutRef.current);
        if (redirectResetTimerRef.current) clearTimeout(redirectResetTimerRef.current);
      };
    }

    supabase.auth
      .getUser()
      .then(({ data: { user }, error: userError }) => {
        if (cancelled || userError || !user || redirectingRef.current) return;
        const destination = safeNext || `${baseUrl || ''}/dashboard`;
        if (pathname === destination) return;
        redirectingRef.current = true;
        router.replace(destination);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (submitTimeoutRef.current) {
        clearTimeout(submitTimeoutRef.current);
        submitTimeoutRef.current = null;
      }
      if (redirectResetTimerRef.current) {
        clearTimeout(redirectResetTimerRef.current);
        redirectResetTimerRef.current = null;
      }
    };
  }, [baseUrl, pathname, router, safeNext, supabase]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name as 'email' | 'password']) {
      setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    }
    if (error) setError('');
  };

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current || isLoading || redirectingRef.current) return;

    const email = normalizeEmail(formData.email);
    const password = formData.password;
    const nextErrors: { email?: string; password?: string } = {};

    if (!email) {
      nextErrors.email = 'Email is required.';
    } else if (!isValidEmail(email)) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Password is required.';
    }

    if (nextErrors.email || nextErrors.password) {
      setFieldErrors(nextErrors);
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);
    setError('');
    setFieldErrors({});
    setResendMessage(null);

    if (submitTimeoutRef.current) clearTimeout(submitTimeoutRef.current);
    submitTimeoutRef.current = setTimeout(() => {
      if (!redirectingRef.current) {
        submittingRef.current = false;
        setIsLoading(false);
        setError('Sign in is taking longer than expected. Please try again.');
      }
    }, 15000);

    const form = new FormData();
    form.append('email', email);
    form.append('password', password);
    if (safeNext) {
      form.append('next', safeNext);
    }
    if (baseUrl) {
      form.append('baseUrl', baseUrl);
    }

    try {
      const result = await signIn(form);
      if (result?.error) {
        setError(result.error);
        submittingRef.current = false;
        setIsLoading(false);
      } else if (result?.redirectTo) {
        redirectingRef.current = true;
        router.replace(result.redirectTo);
        router.refresh();
        if (redirectResetTimerRef.current) clearTimeout(redirectResetTimerRef.current);
        redirectResetTimerRef.current = setTimeout(() => {
          submittingRef.current = false;
          setIsLoading(false);
        }, 8000);
      } else {
        submittingRef.current = false;
        setIsLoading(false);
      }
    } catch {
      setError('Unable to sign in right now. Please try again.');
      submittingRef.current = false;
      setIsLoading(false);
    } finally {
      if (submitTimeoutRef.current) {
        clearTimeout(submitTimeoutRef.current);
        submitTimeoutRef.current = null;
      }
    }
  }

  async function handleResendFromLogin() {
    const email = normalizeEmail(formData.email);
    if (!email || !isValidEmail(email)) {
      setResendMessage({ type: 'error', text: 'Please enter a valid email address above first.' });
      return;
    }
    if (isResending || resendCooldown > 0) return;

    setIsResending(true);
    setResendMessage(null);
    try {
      const result = await resendVerificationEmail(email);
      if (result.error) {
        setResendMessage({ type: 'error', text: result.error });
      } else {
        setResendMessage({ type: 'success', text: result.message || 'Verification email sent.' });
        setResendCooldown(60);
      }
    } catch {
      setResendMessage({ type: 'error', text: 'Could not resend verification email. Please try again.' });
    } finally {
      setIsResending(false);
    }
  }

  const lowerError = error.toLowerCase();
  const isUnverifiedError =
    Boolean(error) &&
    (lowerError.includes('email not confirmed') ||
      lowerError.includes('confirmation link') ||
      lowerError.includes('not verified') ||
      lowerError.includes('verify your email'));

  return (
    <div className="auth-container">
      <div className="auth-bg-effects">
        <div className="auth-orb auth-orb-1" />
        <div className="auth-orb auth-orb-2" />
        <div className="auth-orb auth-orb-3" />
      </div>

      <div className="auth-card" style={{ position: 'relative' }}>
        <Link href={baseUrl || '/'} className="auth-back-link">
          ← Home
        </Link>
        <div className="auth-header">
          <span className="auth-logo" style={{ overflow: 'hidden', borderRadius: '9999px', display: 'inline-block' }}>
            <Image
              src={resolvedLogoUrl || '/images/debuggerzz-logo.png'}
              alt={brandName ? `${brandName} Logo` : 'Debuggerzz Logo'}
              width={56}
              height={56}
              sizes="56px"
              priority
              unoptimized={Boolean(resolvedLogoUrl && !isOptimizableImageUrl(resolvedLogoUrl))}
              style={{ width: '56px', height: '56px', borderRadius: '9999px', objectFit: 'cover', border: '1.5px solid var(--border)' }}
            />
          </span>
          <h1 className="auth-title">{brandName ? `Sign in to ${brandName}` : 'Welcome Back'}</h1>
          <p className="auth-subtitle">Sign in to continue your learning journey</p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {message && !error && <div className="auth-success" role="status">{message}</div>}

          {error &&
            (isUnverifiedError ? (
              <div className="auth-warning" role="alert">
                <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>Email not verified</div>
                <div style={{ fontSize: 'var(--text-xs)', lineHeight: 1.4 }}>
                  Please verify your email before signing in. Check your inbox or click below to resend.
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  isLoading={isResending}
                  disabled={resendCooldown > 0 || isResending}
                  onClick={handleResendFromLogin}
                  style={{ width: '100%' }}
                >
                  {resendCooldown > 0 ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <RefreshCw size={14} className="spin" /> Resend available in {resendCooldown}s
                    </span>
                  ) : (
                    'Resend Verification Email'
                  )}
                </Button>
                {resendMessage && (
                  <div
                    style={{
                      fontSize: 'var(--text-xs)',
                      color: resendMessage.type === 'error' ? 'var(--destructive)' : 'var(--success)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    {resendMessage.type === 'error' ? <AlertCircle size={14} /> : <CheckCircle2 size={14} />}
                    <span>{resendMessage.text}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="auth-error" role="alert">{error}</div>
            ))}

          <Input
            name="email"
            type="email"
            label="Email"
            placeholder="your@email.com"
            autoComplete="email"
            icon={<Mail size={18} />}
            value={formData.email}
            onChange={handleChange}
            error={fieldErrors.email}
            disabled={isLoading}
            required
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <Input
              name="password"
              type="password"
              label="Password"
              placeholder="••••••••"
              autoComplete="current-password"
              icon={<Lock size={18} />}
              value={formData.password}
              onChange={handleChange}
              error={fieldErrors.password}
              disabled={isLoading}
              required
            />
            <div style={{ textAlign: 'right' }}>
              <Link href={`${baseUrl || ''}/forgot-password`} style={{ fontSize: 'var(--text-sm)', color: 'var(--primary)', textDecoration: 'none' }}>
                Forgot Password?
              </Link>
            </div>
          </div>

          <Button type="submit" fullWidth isLoading={isLoading} disabled={isLoading} size="lg" data-no-global-loader="true">
            Sign In
          </Button>

          <div className="auth-divider" aria-hidden="true">
            <span>or</span>
          </div>

          <button
            type="button"
            disabled
            aria-disabled="true"
            className="auth-oauth-disabled"
            title="Google Sign-In is currently disabled"
          >
            Google Sign-In — Coming Soon
          </button>
        </form>

        <div className="auth-footer">
          <p>
            Don&apos;t have an account?{' '}
            <Link href={`${baseUrl || ''}/signup`} className="auth-link">Sign Up</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
