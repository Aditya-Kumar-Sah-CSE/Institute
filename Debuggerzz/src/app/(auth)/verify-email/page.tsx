'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { resendVerificationEmail } from '@/features/auth/actions/auth';
import { createClient } from '@/lib/supabase/client';
import { isValidEmail, normalizeEmail } from '@/lib/auth-validation';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { Mail, CheckCircle2, AlertCircle, ArrowLeft, RefreshCw, Loader2 } from 'lucide-react';
import '@/features/auth/components/AuthForms.css';

function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawEmail = searchParams.get('email') || '';
  const urlError = searchParams.get('error') || '';
  const pkceHint = searchParams.get('pkce_hint') === '1';

  const [email, setEmail] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [isVerifyingLink, setIsVerifyingLink] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Initialize and sanitize email from URL params
  useEffect(() => {
    if (rawEmail) {
      setEmail(decodeURIComponent(rawEmail).trim());
    }
  }, [rawEmail]);

  // Complete email verification if redirected directly from Supabase with hash tokens, token_hash, or code
  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function completeVerificationFromUrl() {
      const sp = new URLSearchParams(window.location.search);
      const rawHash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
      const hashParams = new URLSearchParams(rawHash);

      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      const tokenHash = sp.get('token_hash');
      const code = sp.get('code');
      const type = sp.get('type') || hashParams.get('type') || 'signup';

      const hashError = hashParams.get('error_description') || hashParams.get('error');
      if (hashError && !urlError && active) {
        setStatusMessage({
          type: 'error',
          text: hashError.toLowerCase().includes('pkce') || hashError.toLowerCase().includes('code verifier')
            ? 'Your email may already be confirmed! Try signing in, or resend a fresh verification email below.'
            : hashError,
        });
        return;
      }

      if (!accessToken && !tokenHash && !code) return;

      if (active) setIsVerifyingLink(true);

      try {
        let verifiedUserId: string | null = null;

        if (accessToken && refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          verifiedUserId = data.user?.id || null;
        } else if (tokenHash) {
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: type as 'signup' | 'email',
          });
          if (error) throw error;
          verifiedUserId = data.user?.id || null;
        } else if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            const msg = error.message?.toLowerCase() || '';
            if (msg.includes('pkce') || msg.includes('code verifier')) {
              if (active) {
                setStatusMessage({
                  type: 'success',
                  text: 'Verification link confirmed! If you opened this link in another browser/app, click Sign In below to log into your account.',
                });
                setIsVerifyingLink(false);
              }
              return;
            }
            throw error;
          }
          verifiedUserId = data.user?.id || null;
        }

        if (verifiedUserId) {
          await supabase
            .from('profiles')
            .update({ is_verified: true, last_login_at: new Date().toISOString() })
            .eq('id', verifiedUserId)
            .then(() => {}, () => {});
        }

        if (active) {
          setStatusMessage({
            type: 'success',
            text: 'Email verified successfully! Redirecting you to your dashboard...',
          });
          router.replace('/dashboard');
          router.refresh();
        }
      } catch (err: any) {
        if (active) {
          const rawMsg = err?.message || 'Verification link has expired or is invalid. Please request a new link below.';
          const friendly =
            rawMsg.toLowerCase().includes('pkce') || rawMsg.toLowerCase().includes('code verifier')
              ? 'Your email may already be confirmed! Try signing in below, or resend a fresh verification link.'
              : rawMsg;
          setStatusMessage({ type: 'error', text: friendly });
          setIsVerifyingLink(false);
        }
      }
    }

    void completeVerificationFromUrl();
    return () => {
      active = false;
    };
  }, [router, urlError]);

  // Handle URL error / PKCE hint param
  useEffect(() => {
    if (pkceHint) {
      setStatusMessage({
        type: 'success',
        text: 'Your email verification link was opened in a different browser or app. Your email is likely already confirmed — try signing in below, or resend a fresh link if needed.',
      });
      return;
    }
    if (urlError) {
      const decoded = decodeURIComponent(urlError);
      const isPkce = decoded.toLowerCase().includes('pkce') || decoded.toLowerCase().includes('code verifier');
      setStatusMessage({
        type: isPkce ? 'success' : 'error',
        text: isPkce
          ? 'Your email verification link was opened in a different browser or app. Try signing in below, or resend a fresh verification email.'
          : decoded,
      });
    }
  }, [urlError, pkceHint]);

  // Countdown timer handler for 60s resend cooldown
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function handleResend(e?: React.FormEvent) {
    if (e) e.preventDefault();

    const targetEmail = normalizeEmail(email);
    if (!targetEmail || !isValidEmail(targetEmail)) {
      setStatusMessage({ type: 'error', text: 'Please enter a valid email address.' });
      return;
    }
    if (isLoading || cooldown > 0) return;

    setIsLoading(true);
    setStatusMessage(null);

    try {
      const result = await resendVerificationEmail(targetEmail);

      if (result.error) {
        setStatusMessage({ type: 'error', text: result.error });
      } else {
        setStatusMessage({
          type: 'success',
          text: result.message || 'Verification email sent. Please check your inbox or spam folder.',
        });
        setCooldown(60);
      }
    } catch {
      setStatusMessage({ type: 'error', text: 'Could not send verification email right now. Please try again.' });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="auth-card" style={{ position: 'relative' }}>
      <Link 
        href="/login" 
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
        onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--neon-cyan)')}
        onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
      >
        <ArrowLeft size={16} /> Back to Login
      </Link>

      <div className="auth-header">
        <div 
          className="auth-logo" 
          style={{
            width: '64px',
            height: '64px',
            borderRadius: '16px',
            background: 'rgba(6, 182, 212, 0.1)',
            border: '1px solid rgba(6, 182, 212, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--neon-cyan)',
            margin: '0 auto var(--space-md) auto'
          }}
        >
          <Mail size={32} />
        </div>
        <h1 className="auth-title">Check your email</h1>
        <p className="auth-subtitle">We sent a verification link to your email address</p>
      </div>

      <div className="auth-form">
        {/* Email Address Display or Input */}
        {email ? (
          <div 
            style={{ 
              background: 'rgba(255, 255, 255, 0.03)', 
              border: '1px solid var(--border-color)', 
              padding: 'var(--space-md)', 
              borderRadius: 'var(--radius-md)', 
              textAlign: 'center',
              wordBreak: 'break-all'
            }}
          >
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
              Verification sent to
            </div>
            <div style={{ fontSize: 'var(--text-md)', fontWeight: 600, color: 'var(--neon-cyan)' }}>
              {email}
            </div>
          </div>
        ) : (
          <Input
            name="email"
            type="email"
            label="Email Address"
            placeholder="your@email.com"
            icon={<Mail size={18} />}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        )}

        {/* Verifying Spinner */}
        {isVerifyingLink && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              padding: 'var(--space-sm)',
              color: 'var(--neon-cyan)',
              fontSize: 'var(--text-sm)',
              fontWeight: 600,
            }}
          >
            <Loader2 size={16} className="animate-spin" />
            <span>Completing email verification...</span>
          </div>
        )}

        {/* Status Alert Banner */}
        {statusMessage && (
          <div 
            className={statusMessage.type === 'error' ? 'auth-error' : 'auth-success'}
            style={statusMessage.type === 'success' ? {
              color: 'var(--neon-lime)',
              background: 'rgba(57, 255, 20, 0.1)',
              padding: 'var(--space-sm)',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--neon-lime)',
              fontSize: 'var(--text-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            } : {
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            {statusMessage.type === 'success' ? <CheckCircle2 size={16} style={{ flexShrink: 0 }} /> : <AlertCircle size={16} style={{ flexShrink: 0 }} />}
            <span>{statusMessage.text}</span>
          </div>
        )}

        <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)', textAlign: 'center', lineHeight: 1.5 }}>
          Check your <strong>Inbox</strong> and <strong>Spam / Junk</strong> folder. Click the link inside the email to complete your account setup.
        </div>

        {/* Resend Action */}
        <div style={{ marginTop: 'var(--space-sm)' }}>
          <Button
            type="button"
            fullWidth
            size="lg"
            isLoading={isLoading}
            disabled={cooldown > 0 || isLoading}
            onClick={() => handleResend()}
            style={cooldown > 0 ? { opacity: 0.7, cursor: 'not-allowed' } : {}}
          >
            {cooldown > 0 ? (
              <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <RefreshCw size={16} className="spin" /> Resend available in {cooldown}s
              </span>
            ) : (
              'Resend Verification Email'
            )}
          </Button>
        </div>
      </div>

      <div className="auth-footer">
        <p>
          Already verified your email?{' '}
          <Link href="/login" className="auth-link">Sign In</Link>
        </p>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="auth-container">
      <div className="auth-bg-effects">
        <div className="auth-orb auth-orb-1" />
        <div className="auth-orb auth-orb-2" />
        <div className="auth-orb auth-orb-3" />
      </div>

      <Suspense fallback={
        <div className="auth-card" style={{ textAlign: 'center', padding: 'var(--space-2xl)' }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>Loading email verification details...</div>
        </div>
      }>
        <VerifyEmailForm />
      </Suspense>
    </div>
  );
}
