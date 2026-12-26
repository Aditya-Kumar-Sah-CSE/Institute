'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { resetPasswordRequest } from '@/features/auth/actions/auth';
import { isValidEmail, normalizeEmail } from '@/lib/auth-validation';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { LockKeyhole, Mail } from 'lucide-react';
import './AuthForms.css';

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingRef.current || isLoading) return;

    const normalized = normalizeEmail(email);
    if (!normalized || !isValidEmail(normalized)) {
      setError('Please enter a valid email address.');
      return;
    }

    submittingRef.current = true;
    setIsLoading(true);
    setError('');
    setSuccess('');

    try {
      const formData = new FormData();
      formData.append('email', normalized);
      const result = await resetPasswordRequest(formData);
      if (result?.error) {
        setError(result.error);
      } else {
        setSuccess(
          result?.message ||
            'If an account is registered with this email, a password reset link has been sent. Please check your inbox and spam folder.'
        );
      }
    } catch {
      setError('Unable to send reset link right now. Please try again.');
    } finally {
      submittingRef.current = false;
      setIsLoading(false);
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
        <Link href="/login" className="auth-back-link">
          ← Back to Login
        </Link>
        <div className="auth-header">
          <span className="auth-logo"><LockKeyhole size={48} style={{ color: 'var(--primary)' }} /></span>
          <h1 className="auth-title">Reset Password</h1>
          <p className="auth-subtitle">Enter your email to receive a password reset link</p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          {success && <div className="auth-success" role="status">{success}</div>}
          {error && <div className="auth-error" role="alert">{error}</div>}

          {!success && (
            <>
              <Input
                name="email"
                type="email"
                label="Email"
                placeholder="your@email.com"
                autoComplete="email"
                icon={<Mail size={18} />}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError('');
                }}
                disabled={isLoading}
                required
              />

              <Button type="submit" fullWidth isLoading={isLoading} disabled={isLoading} size="lg" data-no-global-loader="true">
                Send Reset Link
              </Button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
