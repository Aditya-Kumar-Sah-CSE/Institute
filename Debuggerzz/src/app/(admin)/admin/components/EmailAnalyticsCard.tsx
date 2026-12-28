import Card from '@/components/ui/Card';
import { getUser } from '@/lib/supabase/server';
import { getOrCreateProfile } from '@/lib/profile';
import { isAdminRole } from '@/lib/role-utils';
import { isSuperAdmin } from '@/lib/super-admin';
import { getOptionalAdminClient } from '@/features/code-arena/server';
import { getComprehensiveEmailAnalytics } from '@/lib/email/service';
import { getBrevoAnalyticsDashboardData } from '@/lib/email/brevoClient';
import EmailAnalyticsCharts from './EmailAnalyticsCharts';
import BrevoAnalyticsSection from './BrevoAnalyticsSection';
import {
  Mail,
  Send,
  AlertTriangle,
  BellOff,
  Users,
  RefreshCw,
  Clock,
  CalendarClock,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  Gauge,
} from 'lucide-react';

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

  const [stats, brevoData] = await Promise.all([
    getComprehensiveEmailAnalytics(adminClient),
    getBrevoAnalyticsDashboardData(adminClient),
  ]);
  const appQuotaPct =
    stats.dailyCap > 0 ? Math.min(100, Math.round((stats.sentToday / stats.dailyCap) * 100)) : 0;

  const metrics = [
    { label: 'Sent Today (IST)', value: stats.sentToday, icon: Send, color: 'var(--primary)' },
    { label: 'Sent This Month', value: stats.sentThisMonth, icon: Mail, color: 'var(--text-primary)' },
    { label: 'Delivered', value: stats.delivered, icon: CheckCircle2, color: 'var(--primary)' },
    { label: 'Failed', value: stats.failedEmails, icon: AlertTriangle, color: stats.failedEmails > 0 ? 'var(--destructive)' : 'var(--text-secondary)' },
    { label: 'Pending Queue', value: stats.pending, icon: Clock, color: 'var(--text-primary)' },
    { label: 'Scheduled Tomorrow', value: stats.scheduledForTomorrow, icon: CalendarClock, color: 'var(--text-primary)' },
    { label: 'Retried (attempts > 1)', value: stats.retried, icon: RotateCcw, color: 'var(--text-secondary)' },
    { label: 'Bounced', value: stats.bounced, icon: ShieldAlert, color: stats.bounced > 0 ? 'var(--destructive)' : 'var(--text-secondary)' },
    { label: 'Unsubscribed', value: stats.unsubscribedStudents, icon: BellOff, color: 'var(--text-secondary)' },
    { label: 'Enrolled Learners', value: stats.totalEnrolledStudents, icon: Users, color: 'var(--primary)' },
  ];

  return (
    <Card variant="glass" padding="lg">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Mail size={20} style={{ color: 'var(--primary)' }} />
            Email Analytics &amp; Quota Dashboard
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
            Admin / Developer only · Provider: <strong style={{ color: 'var(--text-primary)' }}>{stats.provider}</strong> · Suppressed: <strong style={{ color: 'var(--text-primary)' }}>{stats.suppressedEmails}</strong>
          </p>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {stats.unavailable && (
            <span style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Migration 165 pending
            </span>
          )}
          {!stats.migration168Ready && (
            <span style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Migration 168 pending (priority/templates)
            </span>
          )}
        </div>
      </div>

      {/* Global Daily Quota Bar + Brevo Shared Pool Limitation Warning */}
      <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border)', marginBottom: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
          <span style={{ fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Gauge size={14} style={{ color: 'var(--primary)' }} />
            Daily Application Quota: {stats.sentToday} / {stats.dailyCap} ({stats.remainingAppQuota} remaining)
          </span>
          <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
            Est. Brevo Free Pool Headroom: <strong style={{ color: 'var(--text-primary)' }}>{stats.estimatedBrevoHeadroom}</strong> / {stats.brevoPoolLimit}
          </span>
        </div>
        <div style={{ height: '7px', borderRadius: '999px', background: 'var(--secondary)', overflow: 'hidden', marginTop: '8px' }}>
          <div style={{ width: `${appQuotaPct}%`, height: '100%', background: appQuotaPct >= 90 ? '#dc2626' : '#15803d', borderRadius: '999px' }} />
        </div>
        <p style={{ margin: '8px 0 0 0', fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {stats.authEmailsNote}
        </p>
      </div>

      {/* 10 Compact KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 145px), 1fr))', gap: '8px', marginBottom: '8px' }}>
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} style={{ padding: '11px 12px', borderRadius: '10px', background: 'var(--secondary)', border: '1px solid var(--border)', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', color: 'var(--text-secondary)', fontSize: '10.5px', fontWeight: 600 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.label}</span>
                <Icon size={13} style={{ color: m.color, flexShrink: 0 }} />
              </div>
              <div style={{ fontSize: '1.25rem', fontWeight: 800, color: m.color, marginTop: '4px', fontVariantNumeric: 'tabular-nums' }}>
                {m.value}
              </div>
            </div>
          );
        })}
      </div>

      <EmailAnalyticsCharts
        dailyUsage14d={stats.dailyUsage14d}
        categories={stats.categories}
        deliveryRatePct={stats.deliveryRatePct}
        failureRatePct={stats.failureRatePct}
        delivered={stats.delivered}
        failed={stats.failedEmails}
      />

      {/* External Platform Sync Status (preserved) */}
      <div style={{ borderTop: '1px solid var(--border)', marginTop: '16px', paddingTop: '12px' }}>
        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px' }}>
          <RefreshCw size={13} /> External Platform Sync Status
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '8px' }}>
          {stats.platformSync.map((p) => (
            <div key={p.platform} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border)', fontSize: '12px' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{p.platform}</strong>
              <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ color: 'var(--primary)' }}>{p.ok} ok</span>
                {p.rateLimited > 0 ? ` · ${p.rateLimited} 429` : ''}
                {p.error > 0 ? <span style={{ color: 'var(--destructive)' }}>{` · ${p.error} err`}</span> : ''}
                {p.pending > 0 ? ` · ${p.pending} idle` : ''}
              </span>
            </div>
          ))}
        </div>
      </div>
      <BrevoAnalyticsSection initial={brevoData} />
    </Card>
  );
}
