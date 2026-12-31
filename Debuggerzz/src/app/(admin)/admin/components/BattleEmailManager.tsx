'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { buildCustomCampaignEmail } from '@/lib/email/templates';
import { withHiddenPreviewScrollbars } from '@/lib/email/sanitize';
import {
  Send,
  Save,
  Eye,
  EyeOff,
  MailCheck,
  AlertCircle,
  Loader2,
  Users,
  Search,
  CalendarClock,
  FileCode2,
  Trash2,
  CheckSquare,
  Square,
  Plus,
} from 'lucide-react';

interface BattleOption {
  id: string;
  title: string;
  status: string;
  start_time: string | null;
  duration_minutes: number | null;
  join_code: string | null;
  participant_count: number;
}

interface RecipientRow {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastActiveAt: string | null;
  xp: number;
}

interface FilterOption {
  id: string;
  title: string;
}

interface SavedTemplate {
  id: string;
  name: string;
  category: string;
  subject: string;
  heading: string;
  body_html: string;
  cta_label: string;
  cta_url: string;
  updated_at: string;
}

interface CampaignRow {
  id: string;
  topic: string;
  category: string;
  battle_id: string | null;
  subject: string;
  heading: string;
  body_html: string;
  cta_label: string;
  cta_url: string;
  audience_mode: string;
  scheduled_for: string | null;
  priority: number;
  status: string;
  total_targeted: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  sent_at: string | null;
  updated_at: string;
}

type AudienceMode = 'participants' | 'all_students' | 'selected_ids' | 'filters' | 'manual_emails';

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  maxWidth: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  padding: '9px 11px',
  borderRadius: '8px',
  border: '1px solid var(--border)',
  background: 'var(--bg-input, var(--secondary))',
  color: 'var(--text-primary)',
  fontSize: '0.85rem',
};

const LABEL_STYLE: React.CSSProperties = {
  display: 'block',
  fontSize: '11.5px',
  fontWeight: 600,
  color: 'var(--text-secondary)',
  marginBottom: '4px',
};

const TOOLBAR_BTN: React.CSSProperties = {
  padding: '4px 8px',
  fontSize: '11px',
  fontWeight: 700,
  borderRadius: '6px',
  border: '1px solid var(--border)',
  background: 'var(--secondary)',
  color: 'var(--text-primary)',
  cursor: 'pointer',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function BattleEmailManager() {
  const [tab, setTab] = useState<'compose' | 'templates' | 'history'>('compose');
  const [storageReady, setStorageReady] = useState(true);
  const [templatesReady, setTemplatesReady] = useState(true);
  const [siteUrl] = useState('https://institute-ashen.vercel.app');

  const [battles, setBattles] = useState<BattleOption[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [courses, setCourses] = useState<FilterOption[]>([]);
  const [sheets, setSheets] = useState<FilterOption[]>([]);

  // Composer state
  const [campaignId, setCampaignId] = useState<string>('');
  const [topic, setTopic] = useState('Coding Battle');
  const [category, setCategory] = useState('coding_battle');
  const [battleId, setBattleId] = useState('');
  const [subject, setSubject] = useState('');
  const [heading, setHeading] = useState('');
  const [bodyHtml, setBodyHtml] = useState('<p>Write your message here...</p>');
  const [ctaLabel, setCtaLabel] = useState('Open Debuggerzz');
  const [ctaUrl, setCtaUrl] = useState('/code-arena');
  const [priority, setPriority] = useState(6);
  const [scheduledFor, setScheduledFor] = useState('');
  const [templateName, setTemplateName] = useState('');

  // Recipients state
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('selected_ids');
  const [searchQ, setSearchQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('student');
  const [courseFilter, setCourseFilter] = useState('');
  const [sheetFilter, setSheetFilter] = useState('');
  const [activityFilter, setActivityFilter] = useState('all');
  const [recipients, setRecipients] = useState<RecipientRow[]>([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [manualText, setManualText] = useState('');
  const [loadingRecipients, setLoadingRecipients] = useState(false);

  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadCampaigns = useCallback(async () => {
    try {
      const [cRes, tRes] = await Promise.all([
        fetch('/api/admin/email-composer/campaigns', { cache: 'no-store' }),
        fetch('/api/admin/email-composer/templates', { cache: 'no-store' }),
      ]);
      if (cRes.ok) {
        const json = await cRes.json();
        setStorageReady(Boolean(json.storageReady));
        setCampaigns(Array.isArray(json.campaigns) ? json.campaigns : []);
        setBattles(Array.isArray(json.battles) ? json.battles : []);
      }
      if (tRes.ok) {
        const tJson = await tRes.json();
        setTemplatesReady(Boolean(tJson.storageReady));
        setTemplates(Array.isArray(tJson.templates) ? tJson.templates : []);
      }
    } catch {
      setStatus({ kind: 'err', text: 'Could not load email campaigns.' });
    }
  }, []);

  const loadRecipients = useCallback(async (signal?: AbortSignal) => {
    setLoadingRecipients(true);
    try {
      const params = new URLSearchParams();
      if (searchQ.trim()) params.set('q', searchQ.trim());
      params.set('role', roleFilter);
      if (courseFilter) params.set('courseId', courseFilter);
      if (sheetFilter) params.set('sheetId', sheetFilter);
      if (activityFilter !== 'all') params.set('activity', activityFilter);
      const res = await fetch(`/api/admin/email-composer/recipients?${params.toString()}`, {
        cache: 'no-store',
        signal,
      });
      if (!res.ok) return;
      const json = await res.json();
      if (signal?.aborted) return;
      setRecipients(Array.isArray(json.recipients) ? json.recipients : []);
      setTotalMatched(Number(json.totalMatched || 0));
      setCourses(Array.isArray(json.courses) ? json.courses : []);
      setSheets(Array.isArray(json.sheets) ? json.sheets : []);
    } catch (err: unknown) {
      if ((err as { name?: string } | null)?.name === 'AbortError' || signal?.aborted) {
        return;
      }
      // Keep UI calm on transient dev-server reconnects
    } finally {
      if (!signal?.aborted) setLoadingRecipients(false);
    }
  }, [searchQ, roleFilter, courseFilter, sheetFilter, activityFilter]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void loadRecipients(controller.signal);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadRecipients]);

  const parsedManualEmails = useMemo(() => {
    const raw = manualText
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const unique = Array.from(new Set(raw));
    const valid = unique.filter((e) => EMAIL_RE.test(e));
    const invalid = unique.filter((e) => !EMAIL_RE.test(e));
    return { valid, invalid };
  }, [manualText]);

  const selectedBattle = useMemo(
    () => battles.find((b) => b.id === battleId) || null,
    [battles, battleId]
  );

  const selectedCount = useMemo(() => {
    if (audienceMode === 'selected_ids') return selectedIds.size;
    if (audienceMode === 'participants') return selectedBattle?.participant_count ?? 0;
    if (audienceMode === 'manual_emails') return Math.min(25, parsedManualEmails.valid.length);
    return totalMatched;
  }, [audienceMode, selectedIds, selectedBattle, parsedManualEmails.valid.length, totalMatched]);

  const previewHtml = useMemo(() => {
    const resolvedCta = ctaUrl.startsWith('/') ? `${siteUrl}${ctaUrl}` : ctaUrl;
    return buildCustomCampaignEmail({
      recipientName: 'Student',
      topic: topic || 'Announcement',
      subject: subject || 'Debuggerzz Update',
      heading: heading || subject || 'Debuggerzz Update',
      bodyHtml,
      ctaLabel: ctaLabel || 'Open Debuggerzz',
      ctaUrl: resolvedCta || siteUrl,
      siteUrl,
      links: {
        managePreferencesUrl: `${siteUrl}/settings/preferences`,
        unsubscribeUrl: `${siteUrl}/unsubscribe?token=preview`,
      },
    }).html;
  }, [topic, subject, heading, bodyHtml, ctaLabel, ctaUrl, siteUrl]);

  const insertTag = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el) {
      setBodyHtml((prev) => `${prev}${before}${after}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = bodyHtml.slice(start, end) || 'text';
    const next = `${bodyHtml.slice(0, start)}${before}${selected}${after}${bodyHtml.slice(end)}`;
    setBodyHtml(next);
  };

  const handleBattleChange = (id: string) => {
    setBattleId(id);
    const b = battles.find((item) => item.id === id);
    if (!b) return;
    setTopic('Coding Battle');
    setCategory('coding_battle');
    setSubject(`Coding Battle: ${b.title}`);
    setHeading(b.title);
    const timeTxt = b.start_time
      ? new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          hour12: true,
        }).format(new Date(b.start_time)) + ' IST'
      : 'TBA';
    setBodyHtml(
      `<p>Get ready to compete in <strong>${b.title}</strong> on Debuggerzz Code Arena!</p>` +
        `<ul><li><strong>Start:</strong> ${timeTxt}</li>` +
        `${b.duration_minutes ? `<li><strong>Duration:</strong> ${b.duration_minutes} minutes</li>` : ''}` +
        `${b.join_code ? `<li><strong>Join Code:</strong> <code>${b.join_code}</code></li>` : ''}</ul>` +
        `<p>Open the battle lobby early and good luck!</p>`
    );
    setCtaLabel('Open Code Arena');
    setCtaUrl('/code-arena');
  };

  const toggleRecipient = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(recipients.map((r) => r.id)));
  };

  const submitCampaign = async (mode: 'draft' | 'test' | 'schedule' | 'send_now') => {
    setStatus(null);
    if (!subject.trim() || !heading.trim() || !bodyHtml.trim()) {
      setStatus({ kind: 'err', text: 'Subject, heading, and body content are required.' });
      return;
    }
    if (mode === 'send_now' || mode === 'schedule') {
      if (audienceMode === 'selected_ids' && selectedIds.size === 0) {
        setStatus({ kind: 'err', text: 'Select at least one recipient first.' });
        return;
      }
      if (audienceMode === 'participants' && !battleId) {
        setStatus({ kind: 'err', text: 'Select a coding battle to target participants.' });
        return;
      }
      if (audienceMode === 'manual_emails' && parsedManualEmails.valid.length === 0) {
        setStatus({ kind: 'err', text: 'Enter at least one valid email address.' });
        return;
      }
    }
    const needBulkConfirm = mode !== 'draft' && mode !== 'test' && selectedCount > 5;
    if (needBulkConfirm) {
      const ok = window.confirm(
        `${mode === 'schedule' ? 'Schedule' : 'Send'} "${subject.trim()}" to ~${selectedCount} recipient(s)?\n\nDaily quota (240/day) is enforced strictly; overflow rolls over cleanly to tomorrow's IST window. Unsubscribed/suppressed emails are skipped.`
      );
      if (!ok) return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/admin/email-composer/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          campaignId: campaignId || undefined,
          topic: topic.trim() || 'Custom Announcement',
          category,
          battleId: battleId || null,
          subject: subject.trim(),
          heading: heading.trim(),
          bodyHtml: bodyHtml.trim(),
          ctaLabel: ctaLabel.trim() || 'Open Debuggerzz',
          ctaUrl: ctaUrl.trim() || '/dashboard',
          audienceMode,
          selectedUserIds: Array.from(selectedIds),
          audienceFilter: {
            role: roleFilter,
            courseId: courseFilter || undefined,
            sheetId: sheetFilter || undefined,
            activity: activityFilter,
          },
          manualEmails: parsedManualEmails.valid.slice(0, 25),
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
          priority,
          confirmBulk: needBulkConfirm ? true : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatus({ kind: 'err', text: json?.error || 'Action failed.' });
        return;
      }
      if (mode === 'test') {
        setStatus({ kind: 'ok', text: `Test email sent to ${json.recipient}.` });
      } else if (mode === 'draft') {
        setCampaignId(json.data?.id || '');
        setStatus({ kind: 'ok', text: 'Draft saved.' });
        await loadCampaigns();
      } else if (mode === 'schedule') {
        setStatus({ kind: 'ok', text: `Scheduled ${json.queued} email(s) (${json.skipped} skipped).` });
        await loadCampaigns();
      } else {
        setStatus({
          kind: 'ok',
          text: `Sent: ${json.sent} · Failed: ${json.failed} · Suppressed: ${json.suppressed} · Deferred to tomorrow: ${json.deferredTomorrow || 0}.`,
        });
        await loadCampaigns();
      }
    } catch {
      setStatus({ kind: 'err', text: 'Network error while communicating with email API.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateName.trim() || !subject.trim() || !bodyHtml.trim()) {
      setStatus({ kind: 'err', text: 'Provide template name, subject, and body first.' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/email-composer/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: templateName.trim(),
          category,
          subject: subject.trim(),
          heading: heading.trim() || subject.trim(),
          body_html: bodyHtml.trim(),
          cta_label: ctaLabel.trim() || 'Open Debuggerzz',
          cta_url: ctaUrl.trim() || '/dashboard',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatus({ kind: 'err', text: json?.error || 'Could not save template.' });
        return;
      }
      setTemplateName('');
      setStatus({ kind: 'ok', text: 'Template saved.' });
      await loadCampaigns();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    if (!window.confirm('Delete this reusable template?')) return;
    const res = await fetch(`/api/admin/email-composer/templates?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setStatus({ kind: 'ok', text: 'Template deleted.' });
      await loadCampaigns();
    }
  };

  const applyTemplate = (t: SavedTemplate) => {
    setCategory(t.category);
    setSubject(t.subject);
    setHeading(t.heading);
    setBodyHtml(t.body_html);
    setCtaLabel(t.cta_label);
    setCtaUrl(t.cta_url);
    setTab('compose');
    setStatus({ kind: 'ok', text: `Loaded template "${t.name}".` });
  };

  return (
    <div id="battle-emails" style={{ minWidth: 0, maxWidth: '100%' }}>
      <Card variant="glass" padding="lg" style={{ minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Send size={19} style={{ color: 'var(--primary)' }} />
              Advanced Email &amp; Live Battle Composer
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
              Admin / Developer only · Search &amp; select recipients, save templates, schedule delivery (IST), preview HTML safely, and send battle/custom campaigns.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(['compose', 'templates', 'history'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                style={{
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 700,
                  borderRadius: '8px',
                  border: tab === k ? '1px solid var(--primary)' : '1px solid var(--border)',
                  background: tab === k ? 'var(--subtle-green, var(--secondary))' : 'var(--secondary)',
                  color: tab === k ? 'var(--primary)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {k === 'compose' ? 'Compose' : k === 'templates' ? `Templates (${templates.length})` : `History (${campaigns.length})`}
              </button>
            ))}
          </div>
        </div>

        {!storageReady && (
          <div style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--secondary)', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
            Migration 168 is pending: drafts, scheduled queue metadata, and reusable templates will persist once applied. Immediate sending, preview, and test emails work right now.
          </div>
        )}

        {status && (
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '8px',
              marginBottom: '12px',
              fontSize: '12.5px',
              border: status.kind === 'ok' ? '1px solid var(--primary)' : '1px solid var(--destructive)',
              background: 'var(--secondary)',
              color: status.kind === 'ok' ? 'var(--primary)' : 'var(--destructive)',
            }}
          >
            {status.kind === 'ok' ? <MailCheck size={15} style={{ flexShrink: 0, marginTop: '2px' }} /> : <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />}
            <span>{status.text}</span>
          </div>
        )}

        {tab === 'compose' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))', gap: '18px', alignItems: 'start', minWidth: 0 }}>
            {/* LEFT: Recipient Picker */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Users size={14} style={{ color: 'var(--primary)' }} /> Recipients
                </span>
                <span style={{ fontSize: '11.5px', fontWeight: 700, color: 'var(--primary)', padding: '2px 8px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--secondary)' }}>
                  Selected: {selectedCount}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {(
                  [
                    ['selected_ids', 'Pick Users'],
                    ['filters', 'By Filters'],
                    ['participants', 'Battle Participants'],
                    ['all_students', 'All Students'],
                    ['manual_emails', 'Manual Emails'],
                  ] as Array<[AudienceMode, string]>
                ).map(([modeKey, label]) => (
                  <button
                    key={modeKey}
                    type="button"
                    onClick={() => setAudienceMode(modeKey)}
                    style={{
                      padding: '5px 9px',
                      fontSize: '11px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: audienceMode === modeKey ? '1px solid var(--primary)' : '1px solid var(--border)',
                      background: audienceMode === modeKey ? 'var(--subtle-green, var(--secondary))' : 'var(--bg-primary)',
                      color: audienceMode === modeKey ? 'var(--primary)' : 'var(--text-secondary)',
                      cursor: 'pointer',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {audienceMode === 'participants' && (
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-battle-select">Select Coding Battle</label>
                  <select id="adv-battle-select" value={battleId} onChange={(e) => handleBattleChange(e.target.value)} style={INPUT_STYLE}>
                    <option value="">Choose a battle...</option>
                    {battles.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.title} ({b.status} · {b.participant_count} joined)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audienceMode === 'manual_emails' ? (
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-manual-emails">Explicit Email Addresses (comma or newline, max 25)</label>
                  <textarea
                    id="adv-manual-emails"
                    rows={5}
                    value={manualText}
                    onChange={(e) => setManualText(e.target.value)}
                    placeholder="student1@example.com, student2@example.com"
                    style={{ ...INPUT_STYLE, resize: 'vertical' }}
                  />
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    Valid: <strong style={{ color: 'var(--primary)' }}>{parsedManualEmails.valid.length}</strong>
                    {parsedManualEmails.invalid.length > 0 && (
                      <span style={{ color: 'var(--destructive)' }}> · Invalid: {parsedManualEmails.invalid.length}</span>
                    )}
                  </div>
                </div>
              ) : (audienceMode === 'selected_ids' || audienceMode === 'filters') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={13} style={{ position: 'absolute', left: '10px', top: '11px', color: 'var(--text-secondary)' }} />
                    <input
                      type="text"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="Search name or email..."
                      style={{ ...INPUT_STYLE, paddingLeft: '30px' }}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap: '6px' }}>
                    <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} style={INPUT_STYLE}>
                      <option value="student">Students only</option>
                      <option value="instructor">Faculty</option>
                      <option value="admin">Admins</option>
                      <option value="all">All roles</option>
                    </select>
                    <select value={activityFilter} onChange={(e) => setActivityFilter(e.target.value)} style={INPUT_STYLE}>
                      <option value="all">Any activity</option>
                      <option value="active_7d">Active (7d)</option>
                      <option value="inactive_7d">Inactive (7d+)</option>
                    </select>
                    <select value={courseFilter} onChange={(e) => setCourseFilter(e.target.value)} style={INPUT_STYLE}>
                      <option value="">All courses</option>
                      {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                    <select value={sheetFilter} onChange={(e) => setSheetFilter(e.target.value)} style={INPUT_STYLE}>
                      <option value="">All sheets</option>
                      {sheets.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                    </select>
                  </div>

                  {audienceMode === 'selected_ids' && (
                    <div style={{ border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden', background: 'var(--bg-primary)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderBottom: '1px solid var(--border)', fontSize: '11px', color: 'var(--text-secondary)' }}>
                        <span>{loadingRecipients ? 'Loading...' : `${totalMatched} matched`}</span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button type="button" onClick={selectAllFiltered} style={{ background: 'none', border: 'none', color: 'var(--primary)', fontWeight: 700, cursor: 'pointer', fontSize: '11px', padding: 0 }}>Select All</button>
                          <button type="button" onClick={() => setSelectedIds(new Set())} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '11px', padding: 0 }}>Clear</button>
                        </div>
                      </div>
                      <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                        {recipients.map((r) => {
                          const checked = selectedIds.has(r.id);
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => toggleRecipient(r.id)}
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '7px 10px',
                                border: 'none',
                                borderBottom: '1px solid var(--border)',
                                background: checked ? 'var(--subtle-green, var(--secondary))' : 'transparent',
                                color: 'var(--text-primary)',
                                textAlign: 'left',
                                cursor: 'pointer',
                                fontSize: '12px',
                              }}
                            >
                              {checked ? <CheckSquare size={14} style={{ color: 'var(--primary)', flexShrink: 0 }} /> : <Square size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />}
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</div>
                                <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {r.email} · {r.role}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT: Content Composer + Safe HTML Toolbar + Preview */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '8px' }}>
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-category">Category</label>
                  <select id="adv-category" value={category} onChange={(e) => setCategory(e.target.value)} style={INPUT_STYLE}>
                    <option value="coding_battle">Battle notification</option>
                    <option value="battle_invitation">Battle invitation</option>
                    <option value="battle_reminder">Battle reminder</option>
                    <option value="battle_result">Battle results</option>
                    <option value="battle_winner">Winner announcement</option>
                    <option value="contest_notification">Contest reminder</option>
                    <option value="manual_campaign">Manual / Custom topic</option>
                    <option value="transactional">Institute announcement</option>
                  </select>
                </div>
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-topic">Topic Badge</label>
                  <input id="adv-topic" type="text" maxLength={120} value={topic} onChange={(e) => setTopic(e.target.value)} style={INPUT_STYLE} />
                </div>
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-priority">Priority (1=High)</label>
                  <select id="adv-priority" value={priority} onChange={(e) => setPriority(Number(e.target.value))} style={INPUT_STYLE}>
                    <option value={1}>1 — Urgent</option>
                    <option value={3}>3 — High</option>
                    <option value={5}>5 — Normal</option>
                    <option value={8}>8 — Campaign</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={LABEL_STYLE} htmlFor="adv-subject">Subject</label>
                <input id="adv-subject" type="text" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Weekend Coding Battle Tonight at 8 PM IST" style={INPUT_STYLE} />
              </div>

              <div>
                <label style={LABEL_STYLE} htmlFor="adv-heading">Email Heading</label>
                <input id="adv-heading" type="text" maxLength={200} value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="e.g. Ready for Weekend SDE Battle?" style={INPUT_STYLE} />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                  <label style={{ ...LABEL_STYLE, marginBottom: 0 }} htmlFor="adv-body">Content (Safe HTML — scripts stripped server-side)</label>
                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                    <button type="button" style={TOOLBAR_BTN} onClick={() => insertTag('<strong>', '</strong>')}>B</button>
                    <button type="button" style={TOOLBAR_BTN} onClick={() => insertTag('<em>', '</em>')}>I</button>
                    <button type="button" style={TOOLBAR_BTN} onClick={() => insertTag('<h3>', '</h3>')}>H3</button>
                    <button type="button" style={TOOLBAR_BTN} onClick={() => insertTag('<ul><li>', '</li></ul>')}>List</button>
                    <button type="button" style={TOOLBAR_BTN} onClick={() => insertTag('<a href="https://institute-ashen.vercel.app">', '</a>')}>Link</button>
                    <button type="button" style={TOOLBAR_BTN} onClick={() => insertTag('<code>', '</code>')}>Code</button>
                  </div>
                </div>
                <textarea
                  ref={textareaRef}
                  id="adv-body"
                  rows={5}
                  value={bodyHtml}
                  onChange={(e) => setBodyHtml(e.target.value)}
                  style={{ ...INPUT_STYLE, fontFamily: 'monospace', fontSize: '12px', resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '8px' }}>
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-cta-label">Button Label</label>
                  <input id="adv-cta-label" type="text" maxLength={60} value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} style={INPUT_STYLE} />
                </div>
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-cta-url">Button URL (/path or https://)</label>
                  <input id="adv-cta-url" type="text" maxLength={500} value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} style={INPUT_STYLE} />
                </div>
                <div>
                  <label style={LABEL_STYLE} htmlFor="adv-schedule">Schedule Future Send (Optional)</label>
                  <input id="adv-schedule" type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} style={INPUT_STYLE} />
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
                <Button type="button" variant="secondary" onClick={() => setShowPreview((p) => !p)} style={{ gap: '6px', padding: '7px 11px', fontSize: '12.5px' }}>
                  {showPreview ? <EyeOff size={14} /> : <Eye size={14} />} {showPreview ? 'Hide Preview' : 'Preview'}
                </Button>
                <Button type="button" variant="secondary" disabled={busy || !storageReady} onClick={() => submitCampaign('draft')} style={{ gap: '6px', padding: '7px 11px', fontSize: '12.5px' }}>
                  <Save size={14} /> Save Draft
                </Button>
                <Button type="button" variant="secondary" disabled={busy || !scheduledFor} onClick={() => submitCampaign('schedule')} style={{ gap: '6px', padding: '7px 11px', fontSize: '12.5px' }}>
                  <CalendarClock size={14} /> Schedule
                </Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => submitCampaign('test')} style={{ gap: '6px', padding: '7px 11px', fontSize: '12.5px' }}>
                  <MailCheck size={14} /> Test to Me
                </Button>
                <Button type="button" variant="primary" disabled={busy} onClick={() => submitCampaign('send_now')} style={{ gap: '6px', padding: '7px 13px', fontSize: '12.5px' }}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Send Now ({selectedCount})
                </Button>
              </div>

              {templatesReady && (
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid var(--border)' }}>
                  <input
                    type="text"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder="Save current body as reusable template..."
                    style={{ ...INPUT_STYLE, flex: '1 1 200px', padding: '6px 10px', fontSize: '12px' }}
                  />
                  <Button type="button" variant="secondary" disabled={busy} onClick={handleSaveTemplate} style={{ gap: '5px', padding: '6px 10px', fontSize: '12px' }}>
                    <Plus size={13} /> Save Template
                  </Button>
                </div>
              )}

              {showPreview && (
                <iframe
                  title="Email Live Preview"
                  sandbox=""
                  className="no-scrollbar"
                  srcDoc={withHiddenPreviewScrollbars(previewHtml)}
                  style={{ width: '100%', height: '380px', border: '1px solid var(--border)', borderRadius: '10px', background: 'var(--card)' }}
                />
              )}
            </div>
          </div>
        )}

        {tab === 'templates' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '10px' }}>
            {templates.length === 0 ? (
              <div style={{ padding: '16px', fontSize: '13px', color: 'var(--text-secondary)', border: '1px dashed var(--border)', borderRadius: '10px' }}>
                {templatesReady ? 'No saved templates yet. Compose an email and click Save Template.' : 'Reusable templates require migration 168.'}
              </div>
            ) : (
              templates.map((t) => (
                <div key={t.id} style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--secondary)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <FileCode2 size={14} style={{ color: 'var(--primary)' }} /> {t.name}
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>{t.subject}</div>
                  <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                    <Button type="button" variant="secondary" onClick={() => applyTemplate(t)} style={{ padding: '4px 10px', fontSize: '11.5px' }}>Use Template</Button>
                    <button type="button" onClick={() => handleDeleteTemplate(t.id)} style={{ ...TOOLBAR_BTN, color: 'var(--destructive)' }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'history' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {campaigns.length === 0 ? (
              <div style={{ padding: '16px', fontSize: '13px', color: 'var(--text-secondary)', border: '1px dashed var(--border)', borderRadius: '10px' }}>
                No campaigns recorded yet.
              </div>
            ) : (
              campaigns.map((c) => (
                <div key={c.id} style={{ padding: '12px', borderRadius: '10px', border: '1px solid var(--border)', background: 'var(--secondary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>{c.subject}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                      {c.topic} · {c.category} · Audience: {c.audience_mode} · Sent {c.sent_count} / Failed {c.failed_count} / Skipped {c.skipped_count}
                    </div>
                  </div>
                  <span style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', padding: '2px 8px', borderRadius: '999px', border: '1px solid var(--border)', color: c.status === 'completed' ? 'var(--primary)' : 'var(--text-secondary)' }}>
                    {c.status}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
