import LoginForm from '@/features/auth/components/LoginForm';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getCompanySettingsCached } from '@/lib/sheet-cache';
import { getCurrentTenant } from '@/lib/tenant';

export const metadata: Metadata = {
  title: 'Login | Debuggerzz',
  description: 'Sign in to Debuggerzz and continue your journey.',
};

export default async function LoginPage() {
  const [tenant, settings] = await Promise.all([
    getCurrentTenant(),
    getCompanySettingsCached(),
  ]);

  const companyName = tenant?.name || settings?.company_name;
  const logoUrl = tenant?.logo || settings?.logo_url;

  return (
    <main>
      <Suspense fallback={<div className="auth-container"><div className="auth-card" style={{ padding: 'var(--space-2xl)', textAlign: 'center' }}>Loading...</div></div>}>
        <LoginForm companyName={companyName} logoUrl={logoUrl} />
      </Suspense>
    </main>
  );
}