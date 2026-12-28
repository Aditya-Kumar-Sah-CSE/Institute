import { redirect } from 'next/navigation';
import { getAuthorizedProfile, INSTRUCTOR_ROLES } from '@/lib/auth';
import { getCompanySettingsCached } from '@/lib/sheet-cache';
import Sidebar from '@/components/layout/Sidebar';
import Navbar from '@/components/layout/Navbar';
import '../(dashboard)/DashboardLayout.css';
import { signOut } from '@/features/auth/actions/auth';
import { SUPER_ADMIN_EMAIL } from '@/lib/constants';

import { DynamicFeedbackWidget as FeedbackWidget } from '@/components/DynamicWrappers';
import { Analytics } from "@vercel/analytics/react";

import MobileBottomNav from '@/components/layout/MobileBottomNav';
import Footer from '@/components/layout/Footer';

export default async function InstructorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [{ profile }, settings] = await Promise.all([
    getAuthorizedProfile({
      allowedRoles: INSTRUCTOR_ROLES,
      onUnauthenticated: '/login',
      onUnauthorized: '/dashboard',
    }),
    getCompanySettingsCached(),
  ]);

  if (!profile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100dvh', gap: '20px', textAlign: 'center', color: 'var(--foreground)', padding: '24px' }}>
        <div>
          <h3>Profile Not Found!</h3>
          <p>Your user profile seems to be missing from the database.</p>
          <p>If you deleted your test user from the 'profiles' table, you MUST also delete it from 'Authentication -&gt; Users' in Supabase!</p>
        </div>
        <form action={signOut}>
          <button type="submit" style={{ padding: '10px 20px', background: 'var(--accent-red, #ff4444)', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>
            Force Sign Out
          </button>
        </form>
      </div>
    );
  }

  if (profile.role === 'instructor' && (profile.status === 'pending' || profile.status === 'rejected')) {
    redirect('/apply-instructor');
  }

  return (
    <div className="dashboard-shell">
      <div className="navbar-wrapper">
        <Navbar 
          companyName={settings?.company_name} 
          companyLogo={settings?.logo_url} 
          profile={profile}
          currentView="instructor"
        />
      </div>
      <div className="main-layout">
        <div className="content-wrapper">
          <main className="dashboard-content">
            {children}
          </main>
          <Footer companyName={settings?.company_name} />
        </div>
        <div className="sidebar-wrapper">
          <Sidebar key="instructor" profile={profile} roleView="instructor" isSuperAdmin={profile.email === SUPER_ADMIN_EMAIL} />
        </div>
      </div>
      <MobileBottomNav view="instructor" />
      <FeedbackWidget />
      <Analytics />
    </div>
  );
}
