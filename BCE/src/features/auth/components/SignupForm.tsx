'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { signUp } from '@/features/auth/actions/auth';
import { createClient } from '@/lib/supabase/client';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { User, Mail, Lock } from 'lucide-react';
import { resolvePlatformBrandName, sanitizeClubPhotoUrl } from '@/lib/club-utils';
import './AuthForms.css';

interface SignupFormProps {
  companyName?: string;
  logoUrl?: string;
  tenantId?: string;
  baseUrl?: string;
}

export default function SignupForm({ companyName, logoUrl, tenantId, baseUrl }: SignupFormProps) {
  const brandName = resolvePlatformBrandName(companyName);
  const resolvedLogoUrl = sanitizeClubPhotoUrl(logoUrl, 256);
  const searchParams = useSearchParams();
  const urlError = searchParams.get('error');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const submittingRef = useRef(false);
  const submitTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: ''
  });

  useEffect(() => {
    if (urlError) {
      setError(urlError);
    }
  }, [urlError]);

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled || !session) return;
      router.replace(`${baseUrl || ''}/dashboard`);
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (submitTimeoutRef.current) {
        clearTimeout(submitTimeoutRef.current);
      }
    };
  }, [router, supabase, baseUrl]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current || isLoading) return;

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);
    setError('');

    if (submitTimeoutRef.current) clearTimeout(submitTimeoutRef.current);
    submitTimeoutRef.current = setTimeout(() => {
      submittingRef.current = false;
      setIsLoading(false);
      setError('Signup request timed out. Please try again.');
    }, 15000);

    const form = new FormData();
    Object.entries(formData).forEach(([key, value]) => {
      form.append(key, value);
    });
    if (baseUrl) {
      form.append('baseUrl', baseUrl);
    }

    try {
      const result = await signUp(form);
      if (result?.error) {
        setError(result.error);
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
        <Link 
          href={baseUrl || "/"} 
          style={{ 
            position: 'absolute', 
            top: 'var(--space-md)', 
            left: 'var(--space-md)', 
            color: 'var(--text-secondary)', 
            textDecoration: 'none', 
            display: 'flex', 
            alignItems: 'center', 
            gap: '4px', 
            fontSize: 'var(--text-sm)',
            transition: 'color 0.2s ease'
          }}
          onMouseEnter={(e) => e.currentTarget.style.color = 'var(--neon-cyan)'}
          onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-secondary)'}
        >
          ← Home
        </Link>
        <div className="auth-header">
          <span className="auth-logo" style={{ overflow: 'hidden', borderRadius: '9999px', display: 'inline-block' }}>
            <img src={resolvedLogoUrl || '/images/debuggerzz-logo.png'} alt={brandName ? `${brandName} Logo` : 'Debuggerzz Logo'} style={{ width: '56px', height: '56px', borderRadius: '9999px', objectFit: 'cover', border: '1.5px solid rgba(56, 189, 248, 0.35)' }} />
          </span>
          <h1 className="auth-title">{brandName}</h1>
          <p className="auth-subtitle">Start your journey</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {error && <div className="auth-error">{error}</div>}
          
          <input type="hidden" name="institution_id" value={tenantId || ''} />

          <Input
            name="name"
            type="text"
            label="Full Name"
            placeholder="Your Name"
            icon={<User size={18} />}
            value={formData.name}
            onChange={handleChange}
            required
          />

          <Input
            name="email"
            type="email"
            label="Email"
            placeholder="your@email.com"
            icon={<Mail size={18} />}
            value={formData.email}
            onChange={handleChange}
            required
          />

          <Input
            name="password"
            type="password"
            label="Password"
            placeholder="Min 6 characters"
            icon={<Lock size={18} />}
            value={formData.password}
            onChange={handleChange}
            required
            minLength={6}
          />

          <Input
            name="confirmPassword"
            type="password"
            label="Confirm Password"
            placeholder="••••••••"
            icon={<Lock size={18} />}
            value={formData.confirmPassword}
            onChange={handleChange}
            required
          />

          <Button type="submit" fullWidth isLoading={isLoading} size="lg" data-no-global-loader="true">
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

