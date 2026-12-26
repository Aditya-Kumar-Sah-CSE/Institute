import { Suspense } from 'react';
import SignupForm from '@/features/auth/components/SignupForm';
import type { Metadata } from 'next';
import { getCompanySettingsCached } from '@/lib/sheet-cache';
import { getCurrentTenant } from '@/lib/tenant';

export const metadata: Metadata = {
  title: 'Sign Up | Debuggerzz',
  description: 'Join Debuggerzz and start your journey.',
};

export default async function SignupPage() {
  const [tenant, settings] = await Promise.all([
    getCurrentTenant(),
    getCompanySettingsCached(),
  ]);

  const companyName = tenant?.name || settings?.company_name;
  const logoUrl = tenant?.logo || settings?.logo_url;

  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center">Loading...</div>}>
      <SignupForm companyName={companyName} logoUrl={logoUrl} tenantId={tenant?.id} />
    </Suspense>
  );
}