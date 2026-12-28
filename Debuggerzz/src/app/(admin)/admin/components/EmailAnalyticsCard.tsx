import Card from '@/components/ui/Card';
import { getUser } from '@/lib/supabase/server';
import { getOrCreateProfile } from '@/lib/profile';
import { isAdminRole } from '@/lib/role-utils';
import { isSuperAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { getEmailAdminAnalytics } from '@/lib/email/service';
import { Mail, Send, AlertTriangle, BellOff, Users, RefreshCw } from 'lucide-react';

export default async function EmailAnalyticsCard() {
  // Defense-in-depth: strictly hidden from faculty/instructors and students
  const user = await getUser();
  if (!user) return null;
  const profile = await getOrCreateProfile(user);
  const allowed =
    isSuperAdmin({ email: user.email, role: profile?.role }) ||
    isAdminRole(profile?.role);
  if (!allowed) return null;

  const adminClient = await getOptionalAdminClient();
  if (!adminClient) return null;

  const stats = await getEmailAdminAnalytics(adminClient);

  const metrics = [
    { label: 'Enrolled Students', value: stats.totalEnrolledStudents, icon: Users, color: 'var(--primary)' },
    { label: 'Sent Today (IST)', value: stats.emailsSentToday, icon: Send, color: 'var(--success)' },
    { label: 'Weekly Sent (7d)', value: stats.weeklySummariesSent, icon: Mail, color: 'var(--primary)' },
    { label: 'Failed Emails', value: stats.failedEmails, icon: AlertTriangle, color: stats.failedEmails > 0 ? 'var(--destructive)' : 'var(--text-secondary)' },
    { label: 'Unsubscribed', value: stats.unsubscribedStudents, icon: BellOff, color: 'var(--warning)' },
  ];

  return (
    <Card variant="glass" padding="lg">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Mail size={20} style={{ color: 'var(--primary)' }} />
            Email Notification &amp; Sync Analytics
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
            Provider: <strong style={{ color: 'var(--text-primary)' }}>{stats.provider}</strong> · Suppressed addresses: <strong style={{ color: 'var(--text-primary)' }}>{stats.suppressedEmails}</strong>
          </p>
        </div>
        {stats.unavailable && (
          <span style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '999px', border: '1px solid var(--warning-border)', background: 'var(--warning-subtle)', color: 'var(--warning-foreground)', fontWeight: 600 }}>
            Migration 165 pending
          </span>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '10px', marginBottom: '16px' }}>
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} style={{ padding: '12px', borderRadius: '10px', background: 'var(--secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', color: 'var(--text-secondary)', fontSize: '11px', fontWeight: 600 }}>
                <span>{m.label}</span>
                <Icon size={14} style={{ color: m.color }} />
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: m.color, marginTop: '6px', fontVariantNumeric: 'tabular-nums' }}>
                {m.value}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
          <RefreshCw size={13} /> External Platform Sync Status
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '8px' }}>
          {stats.platformSync.map((p) => (
            <div key={p.platform} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border)', fontSize: '12px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{p.platform}</strong>
              <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ color: 'var(--success)' }}>{p.ok} ok</span>
                {p.rateLimited > 0 ? ` · ${p.rateLimited} 429` : ''}
                {p.error > 0 ? <span style={{ color: 'var(--destructive)' }}>{` · ${p.error} err`}</span> : ''}
                {p.pending > 0 ? ` · ${p.pending} idle` : ''}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

