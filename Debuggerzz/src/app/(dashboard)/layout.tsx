import { getUser } from '@/lib/supabase/server';
import { getCompanySettingsCached } from '@/lib/sheet-cache';
import { redirect } from 'next/navigation';
import Sidebar from '@/components/layout/Sidebar';
import Navbar from '@/components/layout/Navbar';
import { SUPER_ADMIN_EMAIL } from '@/lib/constants';
import { signOut } from '@/features/auth/actions/auth';
import { getIstDateKey } from '@/lib/utils';
import DailyStreakSync from '@/features/gamification/components/DailyStreakSync';
import {
  DynamicFeedbackWidget as FeedbackWidget,
  DynamicXpCelebrator as XpCelebrator
} from '@/components/DynamicWrappers';
import { Analytics } from "@vercel/analytics/react";

import MobileBottomNav from '@/components/layout/MobileBottomNav';
import Footer from '@/components/layout/Footer';
import './DashboardLayout.css';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser();

  if (!user) {
    redirect('/login');
  }

  const { getOrCreateProfile } = await import('@/lib/profile');
  const [profile, settings] = await Promise.all([
    getOrCreateProfile(user),
    getCompanySettingsCached(),
  ]);

  if (!profile) {
    // Edge case if profile isn't created yet (e.g. deleted from DB manually but not from Auth)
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

  // Defer daily IST streak sync post-paint so DashboardLayout streams immediately
  const todayIst = getIstDateKey(new Date());
  const lastActiveIst = profile.last_active_at ? getIstDateKey(profile.last_active_at) : null;
  const needsStreakSync = lastActiveIst !== todayIst || (profile.streak_days || 0) < 1;

  return (
    <div className="dashboard-shell">
      <div className="navbar-wrapper">
        <Navbar 
          companyName={settings?.company_name} 
          companyLogo={settings?.logo_url} 
          profile={profile}
          currentView="student"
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
          <Sidebar key="student" profile={profile} roleView="student" isSuperAdmin={profile.email === SUPER_ADMIN_EMAIL} />
        </div>
      </div>

      <MobileBottomNav />

      <DailyStreakSync needsSync={needsStreakSync} />
      <XpCelebrator userId={user.id} />
      <FeedbackWidget initialName={profile.name || ''} />
      <Analytics />
    </div>
  );
}
