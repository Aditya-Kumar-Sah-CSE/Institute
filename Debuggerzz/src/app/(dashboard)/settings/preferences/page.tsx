'use client';

import React, { useEffect, useState } from 'react';
import Card from '@/components/ui/Card';
import { ThemeToggle } from '@/components/ThemeToggle';
import Button from '@/components/ui/Button';
import { Sliders, Check, Mail, AlertCircle, BellOff } from 'lucide-react';

interface EmailPrefsState {
  enrollment_confirmation_enabled: boolean;
  daily_progress_enabled: boolean;
  weekly_summary_enabled: boolean;
  unsubscribed_all: boolean;
  preferred_send_hour_ist: number;
  timezone: string;
}

const DEFAULT_PREFS: EmailPrefsState = {
  enrollment_confirmation_enabled: true,
  daily_progress_enabled: true,
  weekly_summary_enabled: true,
  unsubscribed_all: false,
  preferred_send_hour_ist: 8,
  timezone: 'Asia/Kolkata',
};

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => {
  const period = hour >= 12 ? 'PM' : 'AM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return { value: hour, label: `${display}:00 ${period} IST` };
});

export default function SettingsPreferencesPage() {
  const [prefs, setPrefs] = useState<EmailPrefsState>(DEFAULT_PREFS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/email/preferences', { cache: 'no-store' })
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json?.success && json.data) {
          setPrefs({
            enrollment_confirmation_enabled: Boolean(json.data.enrollment_confirmation_enabled),
            daily_progress_enabled: Boolean(json.data.daily_progress_enabled),
            weekly_summary_enabled: Boolean(json.data.weekly_summary_enabled),
            unsubscribed_all: Boolean(json.data.unsubscribed_all),
            preferred_send_hour_ist: Number.isFinite(json.data.preferred_send_hour_ist)
              ? Number(json.data.preferred_send_hour_ist)
              : 8,
            timezone: json.data.timezone || 'Asia/Kolkata',
          });
          setMigrationPending(Boolean(json.migrationPending));
        }
      })
      .catch(() => {
        if (active) setErrorMsg('Could not load saved email preferences.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    setSavedSuccess(false);
    try {
      const res = await fetch('/api/email/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(prefs),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error || 'Failed to save preferences.');
        return;
      }
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch {
      setErrorMsg('Network error while saving preferences.');
    } finally {
      setSaving(false);
    }
  };

  const toggleUnsubscribeAll = (checked: boolean) => {
    setPrefs((prev) => ({
      ...prev,
      unsubscribed_all: checked,
      ...(checked
        ? {
            enrollment_confirmation_enabled: false,
            daily_progress_enabled: false,
            weekly_summary_enabled: false,
          }
        : {}),
    }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-lg)' }}>
      {/* APPEARANCE CARD */}
      <Card variant="glass">
        <h2 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 'bold', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sliders size={20} style={{ color: 'var(--primary)' }} />
          Display &amp; Theme Settings
        </h2>
        <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
          Customize visual preferences and system interface behavior.
        </p>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', background: 'var(--bg-primary)', padding: '16px', borderRadius: '12px', border: '1px solid var(--border)' }}>
          <div>
            <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>Color Theme</div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Toggle between Dark mode and Light mode</div>
          </div>
          <ThemeToggle />
        </div>
      </Card>

      {/* EMAIL NOTIFICATION PREFERENCES */}
      <Card variant="glass">
        <h2 style={{ margin: '0 0 8px 0', fontSize: '18px', fontWeight: 'bold', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Mail size={20} style={{ color: 'var(--primary)' }} />
          Coding Sheet Email Preferences
        </h2>
        <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
          Control which automated coding sheet emails you receive (timezone: Asia/Kolkata).
        </p>

        {migrationPending && (
          <div style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--warning-border)', background: 'var(--warning-subtle)', color: 'var(--warning-foreground)', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertCircle size={15} />
            <span>Email preference storage migration (165) is pending on the database.</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', opacity: loading ? 0.65 : 1 }}>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border)', cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>Enrollment Confirmation Emails</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Receive a confirmation email when you enroll in a new coding sheet.</div>
            </div>
            <input
              type="checkbox"
              disabled={loading || prefs.unsubscribed_all}
              checked={!prefs.unsubscribed_all && prefs.enrollment_confirmation_enabled}
              onChange={(e) => setPrefs((prev) => ({ ...prev, enrollment_confirmation_enabled: e.target.checked }))}
              style={{ width: '18px', height: '18px', flexShrink: 0, accentColor: 'var(--primary)' }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border)', cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>Daily Progress Emails (max 1/day)</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Daily solved count, remaining questions, and gentle streak reminders.</div>
            </div>
            <input
              type="checkbox"
              disabled={loading || prefs.unsubscribed_all}
              checked={!prefs.unsubscribed_all && prefs.daily_progress_enabled}
              onChange={(e) => setPrefs((prev) => ({ ...prev, daily_progress_enabled: e.target.checked }))}
              style={{ width: '18px', height: '18px', flexShrink: 0, accentColor: 'var(--primary)' }}
            />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', padding: '12px 16px', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border)' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>Preferred Daily Send Time</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Default is 8:00 AM IST.</div>
            </div>
            <select
              disabled={loading || prefs.unsubscribed_all || !prefs.daily_progress_enabled}
              value={prefs.preferred_send_hour_ist}
              onChange={(e) => setPrefs((prev) => ({ ...prev, preferred_send_hour_ist: Number(e.target.value) }))}
              style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontSize: '13px' }}
            >
              {HOUR_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border)', cursor: 'pointer' }}>
            <div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>Weekly Progress Summary (Sundays)</div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Consolidated sheet progress, daily activity, and external platform stats.</div>
            </div>
            <input
              type="checkbox"
              disabled={loading || prefs.unsubscribed_all}
              checked={!prefs.unsubscribed_all && prefs.weekly_summary_enabled}
              onChange={(e) => setPrefs((prev) => ({ ...prev, weekly_summary_enabled: e.target.checked }))}
              style={{ width: '18px', height: '18px', flexShrink: 0, accentColor: 'var(--primary)' }}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 16px', background: prefs.unsubscribed_all ? 'var(--destructive-subtle)' : 'var(--bg-primary)', borderRadius: '10px', border: `1px solid ${prefs.unsubscribed_all ? 'var(--destructive-border)' : 'var(--border)'}`, cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <BellOff size={16} style={{ marginTop: '2px', color: 'var(--destructive)', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '13px', color: 'var(--text-primary)', fontWeight: 600 }}>Unsubscribe from All Emails</div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Immediately stops all enrollment, daily, and weekly emails.</div>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={loading}
              checked={prefs.unsubscribed_all}
              onChange={(e) => toggleUnsubscribeAll(e.target.checked)}
              style={{ width: '18px', height: '18px', flexShrink: 0, accentColor: 'var(--destructive)' }}
            />
          </label>
        </div>

        <div style={{ marginTop: '20px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={loading || saving || migrationPending}>
            {saving ? 'Saving...' : 'Save Preferences'}
          </Button>
          {savedSuccess && (
            <span style={{ fontSize: '13px', color: 'var(--success)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <Check size={16} /> Preferences saved!
            </span>
          )}
          {errorMsg && (
            <span style={{ fontSize: '13px', color: 'var(--destructive)', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <AlertCircle size={15} /> {errorMsg}
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}
