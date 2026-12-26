'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { signUp } from '@/features/auth/actions/auth';
import { createClient } from '@/lib/supabase/client';
import {
  isValidEmail,
  normalizeEmail,
  PASSWORD_REQUIREMENTS_TEXT,
  validatePasswordStrength,
} from '@/lib/auth-validation';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { User, Mail, Lock } from 'lucide-react';
import { isOptimizableImageUrl, resolvePlatformBrandName, sanitizeClubPhotoUrl } from '@/lib/club-utils';
import './AuthForms.css';

interface SignupFormProps {
  companyName?: string;
  logoUrl?: string;
  tenantId?: string;
  baseUrl?: string;
}

type FieldErrors = {
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

export default function SignupForm({ companyName, logoUrl, tenantId, baseUrl }: SignupFormProps) {
  const brandName = resolvePlatformBrandName(companyName);
  const resolvedLogoUrl = sanitizeClubPhotoUrl(logoUrl, 256);
  const searchParams = useSearchParams();
  const urlError = searchParams.get('error');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const submittingRef = useRef(false);
  const submitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const redirectResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  useEffect(() => {
    if (urlError) {
      setError(urlError);
    }
  }, [urlError]);

  // Verify existing session with the Auth server (getUser), NOT getSession(),
  // to avoid infinite redirect loops from stale cookies.
  useEffect(() => {
    let cancelled = false;

    const hasAuthCookie =
      typeof document !== 'undefined' && /(?:^|;\s*)(?:sb-|supabase-)/.test(document.cookie || '');
    if (hasAuthCookie) {
      supabase.auth
        .getUser()
        .then(({ data: { user }, error: userError }) => {
          if (cancelled || userError || !user) return;
          router.replace(`${baseUrl || ''}/dashboard`);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      if (submitTimeoutRef.current) clearTimeout(submitTimeoutRef.current);
      if (redirectResetTimerRef.current) clearTimeout(redirectResetTimerRef.current);
    };
  }, [router, supabase, baseUrl]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name as keyof FieldErrors]) {
      setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    }
    if (error) setError('');
  };

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current || isLoading) return;

    const name = formData.name.trim();
    const email = normalizeEmail(formData.email);
    const password = formData.password;
    const confirmPassword = formData.confirmPassword;
    const nextErrors: FieldErrors = {};

    if (!name || name.length < 2) {
      nextErrors.name = 'Please enter your full name (at least 2 characters).';
    }
    if (!email) {
      nextErrors.email = 'Email is required.';
    } else if (!isValidEmail(email)) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    const passwordErr = validatePasswordStrength(password);
    if (passwordErr) {
      nextErrors.password = passwordErr;
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);
    setError('');
    setFieldErrors({});

    if (submitTimeoutRef.current) clearTimeout(submitTimeoutRef.current);
    submitTimeoutRef.current = setTimeout(() => {
      submittingRef.current = false;
      setIsLoading(false);
      setError('Signup request timed out. Please try again.');
    }, 15000);

    const form = new FormData();
    form.append('name', name);
    form.append('email', email);
    form.append('password', password);
    if (tenantId) {
      form.append('institute_id', tenantId);
    }
    if (baseUrl) {
      form.append('baseUrl', baseUrl);
    }

    try {
      const result = await signUp(form);
      if (result?.error) {
        setError(result.error);
        submittingRef.current = false;
        setIsLoading(false);
      } else if (result?.redirectTo) {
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
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'digest' in err &&
        String((err as { digest?: unknown }).digest).startsWith('NEXT_REDIRECT')
      ) {
        throw err;
      }
      setError('Unable to create account right now. Please try again.');
      submittingRef.current = false;
      setIsLoading(false);
    } finally {
      if (submitTimeoutRef.current) {
        clearTimeout(submitTimeoutRef.current);
        submitTimeoutRef.current = null;
      }
    }
  }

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
          <h1 className="auth-title">{brandName}</h1>
          <p className="auth-subtitle">Start your journey</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          {error && <div className="auth-error" role="alert">{error}</div>}

          <Input
            name="name"
            type="text"
            label="Full Name"
            placeholder="Your Name"
            autoComplete="name"
            icon={<User size={18} />}
            value={formData.name}
            onChange={handleChange}
            error={fieldErrors.name}
            disabled={isLoading}
            required
          />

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

          <Input
            name="password"
            type="password"
            label="Password"
            placeholder="Min 8 characters"
            autoComplete="new-password"
            icon={<Lock size={18} />}
            value={formData.password}
            onChange={handleChange}
            error={fieldErrors.password}
            disabled={isLoading}
            required
            minLength={8}
          />
          {!fieldErrors.password && (
            <p className="auth-field-hint">{PASSWORD_REQUIREMENTS_TEXT}</p>
          )}

          <Input
            name="confirmPassword"
            type="password"
            label="Confirm Password"
            placeholder="••••••••"
            autoComplete="new-password"
            icon={<Lock size={18} />}
            value={formData.confirmPassword}
            onChange={handleChange}
            error={fieldErrors.confirmPassword}
            disabled={isLoading}
            required
          />

          <Button type="submit" fullWidth isLoading={isLoading} disabled={isLoading} size="lg" data-no-global-loader="true">
            Create Account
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
            Already have an account?{' '}
            <Link href={`${baseUrl || ''}/login`} className="auth-link">Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
