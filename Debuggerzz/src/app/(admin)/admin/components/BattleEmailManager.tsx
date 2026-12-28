'use client';

import { useEffect, useMemo, useState } from 'react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { buildCodingBattleEmail } from '@/lib/email/templates';
import {
  Swords,
  Plus,
  Save,
  Send,
  Eye,
  EyeOff,
  Trash2,
  Edit3,
  MailCheck,
  AlertCircle,
  Loader2,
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

interface BattleEmailCampaign {
  id: string;
  battle_id: string | null;
  subject: string;
  heading: string;
  body_text: string;
  cta_label: string;
  cta_url: string;
  audience: 'participants' | 'all_students';
  status: 'draft' | 'sent';
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  last_sent_at: string | null;
  updated_at: string;
}

function formatIstPreview(iso: string | null): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  return (
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ms)) + ' IST'
  );
}

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid var(--border)',
  background: 'var(--bg-input, var(--secondary))',
  color: 'var(--text-primary)',
  fontSize: '0.875rem',
  outline: 'none',
};

const LABEL_STYLE: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 600,
  color: 'var(--text-secondary)',
  marginBottom: '4px',
};

export default function BattleEmailManager() {
  const [loading, setLoading] = useState(true);
  const [storageReady, setStorageReady] = useState(true);
  const [provider, setProvider] = useState('unconfigured');
  const [siteUrl, setSiteUrl] = useState('https://institute-ashen.vercel.app');
  const [dailyCap, setDailyCap] = useState(240);
  const [sentToday, setSentToday] = useState(0);
  const [battles, setBattles] = useState<BattleOption[]>([]);
  const [campaigns, setCampaigns] = useState<BattleEmailCampaign[]>([]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [battleId, setBattleId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [heading, setHeading] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [ctaLabel, setCtaLabel] = useState('Join Coding Battle');
  const [ctaUrl, setCtaUrl] = useState('/code-arena');
  const [audience, setAudience] = useState<'participants' | 'all_students'>('participants');

  const [showPreview, setShowPreview] = useState(false);
  const [busyAction, setBusyAction] = useState<'save' | 'test' | 'send' | 'delete' | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const selectedBattle = useMemo(
    () => battles.find((b) => b.id === battleId) || null,
    [battles, battleId]
  );

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/battle-emails', { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setStatusMessage({ kind: 'err', text: err?.error || 'Could not load coding battle emails.' });
        return;
      }
      const json = await res.json();
      setStorageReady(Boolean(json.storageReady));
      setProvider(String(json.provider || 'unconfigured'));
      if (json.siteUrl) setSiteUrl(String(json.siteUrl));
      setDailyCap(Number(json.dailyCap || 240));
      setSentToday(Number(json.sentToday || 0));
      setBattles(Array.isArray(json.battles) ? json.battles : []);
      setCampaigns(Array.isArray(json.campaigns) ? json.campaigns : []);
    } catch {
      setStatusMessage({ kind: 'err', text: 'Failed to connect to battle email API.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const resetComposer = () => {
    setEditingId(null);
    setBattleId('');
    setSubject('');
    setHeading('');
    setBodyText('');
    setCtaLabel('Join Coding Battle');
    setCtaUrl('/code-arena');
    setAudience('participants');
    setStatusMessage(null);
  };

  const handleSelectBattle = (nextId: string) => {
    setBattleId(nextId);
    const b = battles.find((item) => item.id === nextId);
    if (!b) return;
    if (!editingId) {
      const startLabel = formatIstPreview(b.start_time);
      setSubject(`Coding Battle: ${b.title}`);
      setHeading(b.title);
      setBodyText(
        `Get ready for "${b.title}" on Debuggerzz Code Arena!\n\n${
          startLabel ? `Scheduled for ${startLabel}. ` : ''
        }${b.duration_minutes ? `Duration: ${b.duration_minutes} minutes. ` : ''}${
          b.join_code ? `Use join code ${b.join_code} to enter the lobby early.` : 'Log in early to enter the battle lobby.'
        }\n\nGood luck and happy coding!`
      );
      setCtaLabel('Open Code Arena');
      setCtaUrl('/code-arena');
    }
  };

  const handleEditCampaign = (c: BattleEmailCampaign) => {
    setEditingId(c.id);
    setBattleId(c.battle_id || '');
    setSubject(c.subject);
    setHeading(c.heading);
    setBodyText(c.body_text);
    setCtaLabel(c.cta_label);
    setCtaUrl(c.cta_url);
    setAudience(c.audience);
    setStatusMessage(null);
    setShowPreview(false);
  };

  const previewHtml = useMemo(() => {
    const resolvedCta = ctaUrl.startsWith('/') ? `${siteUrl}${ctaUrl}` : ctaUrl;
    return buildCodingBattleEmail({
      studentName: 'Student',
      subject: subject || 'Coding Battle Announcement',
      heading: heading || subject || 'Coding Battle Announcement',
      bodyText: bodyText || 'Your custom battle message will appear here.',
      battleTitle: selectedBattle?.title || null,
      battleStartIstLabel: selectedBattle ? formatIstPreview(selectedBattle.start_time) : null,
      durationMinutes: selectedBattle?.duration_minutes || null,
      joinCode: selectedBattle?.join_code || null,
      ctaLabel: ctaLabel || 'Open Code Arena',
      ctaUrl: resolvedCta || `${siteUrl}/code-arena`,
      links: {
        managePreferencesUrl: `${siteUrl}/settings/preferences`,
        unsubscribeUrl: `${siteUrl}/unsubscribe?token=preview`,
      },
    }).html;
  }, [subject, heading, bodyText, ctaLabel, ctaUrl, selectedBattle, siteUrl]);

  const validateFields = () => {
    if (!subject.trim() || !heading.trim() || !bodyText.trim()) {
      setStatusMessage({ kind: 'err', text: 'Subject, heading, and message body are required.' });
      return false;
    }
    if (!ctaUrl.trim().startsWith('/') && !ctaUrl.trim().startsWith('https://')) {
      setStatusMessage({ kind: 'err', text: 'CTA URL must start with / or https://.' });
      return false;
    }
    if (audience === 'participants' && !battleId) {
      setStatusMessage({ kind: 'err', text: 'Select a coding battle or switch audience to All Active Students.' });
      return false;
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!subject.trim() || !heading.trim() || !bodyText.trim()) {
      setStatusMessage({ kind: 'err', text: 'Subject, heading, and message body are required to save.' });
      return;
    }
    setBusyAction('save');
    setStatusMessage(null);
    try {
      const url = editingId ? `/api/admin/battle-emails/${editingId}` : '/api/admin/battle-emails';
      const method = editingId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          battle_id: battleId || null,
          subject: subject.trim(),
          heading: heading.trim(),
          body_text: bodyText.trim(),
          cta_label: ctaLabel.trim() || 'Join Coding Battle',
          cta_url: ctaUrl.trim() || '/code-arena',
          audience,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatusMessage({ kind: 'err', text: json?.error || 'Failed to save draft.' });
        return;
      }
      setEditingId(json.data.id);
      setStatusMessage({ kind: 'ok', text: editingId ? 'Draft updated.' : 'Draft saved.' });
      await loadData();
    } catch {
      setStatusMessage({ kind: 'err', text: 'Network error while saving draft.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    if (!window.confirm('Delete this saved battle email campaign?')) return;
    setBusyAction('delete');
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/admin/battle-emails/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatusMessage({ kind: 'err', text: json?.error || 'Could not delete draft.' });
        return;
      }
      if (editingId === id) resetComposer();
      setStatusMessage({ kind: 'ok', text: 'Campaign deleted.' });
      await loadData();
    } catch {
      setStatusMessage({ kind: 'err', text: 'Network error while deleting campaign.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSend = async (mode: 'test' | 'send') => {
    if (!validateFields()) return;

    if (mode === 'send') {
      const targetDesc =
        audience === 'participants'
          ? `${selectedBattle?.participant_count ?? 0} registered participant(s) of "${selectedBattle?.title}"`
          : 'all eligible active students (max 60 per batch)';
      const quotaLeft = Math.max(0, dailyCap - sentToday);
      if (
        !window.confirm(
          `Send "${subject.trim()}" to ${targetDesc}?\n\nDaily quota remaining today (IST): ${quotaLeft}/${dailyCap}. Unsubscribed/suppressed emails and faculty/staff are automatically skipped.`
        )
      ) {
        return;
      }
    }

    setBusyAction(mode);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/admin/battle-emails/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          campaignId: editingId || null,
          battleId: battleId || null,
          subject: subject.trim(),
          heading: heading.trim(),
          bodyText: bodyText.trim(),
          ctaLabel: ctaLabel.trim() || 'Join Coding Battle',
          ctaUrl: ctaUrl.trim() || '/code-arena',
          audience,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatusMessage({ kind: 'err', text: json?.error || 'Email send failed.' });
        return;
      }
      if (mode === 'test') {
        setStatusMessage({ kind: 'ok', text: `Test email sent to ${json.recipient}.` });
      } else {
        const extra = [
          json.capReached ? 'Daily cap reached.' : '',
          json.remainingEligible > 0 ? `${json.remainingEligible} more eligible student(s) remain for next batch.` : '',
          json.logWarning || '',
        ]
          .filter(Boolean)
          .join(' ');
        setStatusMessage({
          kind: 'ok',
          text: `Sent: ${json.sent} · Failed: ${json.failed} · Suppressed/Skipped: ${(json.suppressed || 0) + (json.skipped || 0)}.${extra ? ` ${extra}` : ''}`,
        });
        await loadData();
      }
    } catch {
      setStatusMessage({ kind: 'err', text: 'Network error while sending email.' });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div id="battle-emails">
      <Card variant="glass" padding="lg">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 'var(--text-xl)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Swords size={20} style={{ color: 'var(--primary)' }} />
            Coding Battle Email Manager
          </h2>
          <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
            Admin / Developer only · Create, edit, preview, and send Coding Battle announcements to eligible students ({sentToday}/{dailyCap} sent today IST · {provider}).
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {!storageReady && (
            <span style={{ fontSize: '11px', padding: '4px 10px', borderRadius: '999px', border: '1px solid var(--border)', background: 'var(--secondary)', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Migration 167 needed for draft storage
            </span>
          )}
          <Button type="button" variant="secondary" onClick={resetComposer} style={{ gap: '6px', padding: '6px 12px', fontSize: '12px' }}>
            <Plus size={14} /> New Email
          </Button>
        </div>
      </div>

      {statusMessage && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '8px',
            marginBottom: '14px',
            fontSize: '13px',
            border: statusMessage.kind === 'ok' ? '1px solid var(--primary)' : '1px solid var(--destructive)',
            background: 'var(--secondary)',
            color: statusMessage.kind === 'ok' ? 'var(--primary)' : 'var(--destructive)',
          }}
        >
          {statusMessage.kind === 'ok' ? <MailCheck size={16} style={{ flexShrink: 0, marginTop: '2px' }} /> : <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '20px', alignItems: 'start' }}>
        {/* Composer */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '10px' }}>
            <div>
              <label style={LABEL_STYLE} htmlFor="battle-select">Link Coding Battle</label>
              <select
                id="battle-select"
                value={battleId}
                onChange={(e) => handleSelectBattle(e.target.value)}
                style={INPUT_STYLE}
              >
                <option value="">Custom announcement (no battle)</option>
                {battles.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.status} · {b.participant_count} joined)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={LABEL_STYLE} htmlFor="battle-audience">Recipients (Students Only)</label>
              <select
                id="battle-audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value as 'participants' | 'all_students')}
                style={INPUT_STYLE}
              >
                <option value="participants">Registered Battle Participants</option>
                <option value="all_students">All Active Students (max 60/batch)</option>
              </select>
            </div>
          </div>

          <div>
            <label style={LABEL_STYLE} htmlFor="battle-subject">Email Subject</label>
            <input
              id="battle-subject"
              type="text"
              maxLength={200}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Coding Battle Tonight at 8 PM IST!"
              style={INPUT_STYLE}
            />
          </div>

          <div>
            <label style={LABEL_STYLE} htmlFor="battle-heading">Email Heading</label>
            <input
              id="battle-heading"
              type="text"
              maxLength={200}
              value={heading}
              onChange={(e) => setHeading(e.target.value)}
              placeholder="e.g. Ready for Weekend SDE Battle?"
              style={INPUT_STYLE}
            />
          </div>

          <div>
            <label style={LABEL_STYLE} htmlFor="battle-body">Message Body</label>
            <textarea
              id="battle-body"
              rows={5}
              maxLength={8000}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder="Write instructions, rules, timing, and encouragement for students..."
              style={{ ...INPUT_STYLE, resize: 'vertical', lineHeight: 1.5 }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '10px' }}>
            <div>
              <label style={LABEL_STYLE} htmlFor="battle-cta-label">Button Label</label>
              <input
                id="battle-cta-label"
                type="text"
                maxLength={60}
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                style={INPUT_STYLE}
              />
            </div>
            <div>
              <label style={LABEL_STYLE} htmlFor="battle-cta-url">Button URL (/path or https://)</label>
              <input
                id="battle-cta-url"
                type="text"
                maxLength={500}
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                style={INPUT_STYLE}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', paddingTop: '4px' }}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowPreview((p) => !p)}
              style={{ gap: '6px', padding: '8px 12px', fontSize: '13px' }}
            >
              {showPreview ? <EyeOff size={14} /> : <Eye size={14} />}
              {showPreview ? 'Hide Preview' : 'Preview'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyAction !== null || !storageReady}
              onClick={handleSaveDraft}
              style={{ gap: '6px', padding: '8px 12px', fontSize: '13px' }}
            >
              {busyAction === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {editingId ? 'Update Draft' : 'Save Draft'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyAction !== null || provider === 'unconfigured'}
              onClick={() => handleSend('test')}
              style={{ gap: '6px', padding: '8px 12px', fontSize: '13px' }}
            >
              {busyAction === 'test' ? <Loader2 size={14} className="animate-spin" /> : <MailCheck size={14} />}
              Send Test to Me
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busyAction !== null || provider === 'unconfigured'}
              onClick={() => handleSend('send')}
              style={{ gap: '6px', padding: '8px 14px', fontSize: '13px' }}
            >
              {busyAction === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Send to Students
            </Button>
          </div>
        </div>

        {/* Saved Drafts / History OR Live Preview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
          {showPreview ? (
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                Sandboxed Email Preview
              </div>
              <iframe
                title="Coding Battle Email Preview"
                sandbox=""
                srcDoc={previewHtml}
                style={{
                  width: '100%',
                  height: '420px',
                  border: '1px solid var(--border)',
                  borderRadius: '10px',
                  background: '#ffffff',
                }}
              />
            </div>
          ) : (
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                Saved Battle Emails ({campaigns.length})
              </div>
              {loading ? (
                <div style={{ padding: '16px', fontSize: '13px', color: 'var(--text-secondary)', border: '1px solid var(--border)', borderRadius: '10px' }}>
                  Loading battles &amp; saved emails...
                </div>
              ) : campaigns.length === 0 ? (
                <div style={{ padding: '16px', fontSize: '13px', color: 'var(--text-secondary)', border: '1px dashed var(--border)', borderRadius: '10px' }}>
                  {storageReady
                    ? 'No saved drafts yet. Select a coding battle on the left to compose and save your first email.'
                    : 'Draft saving activates once migration 167 is applied. You can still compose, preview, test, and send battle emails right now.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '380px', overflowY: 'auto' }}>
                  {campaigns.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        padding: '12px',
                        borderRadius: '10px',
                        border: editingId === c.id ? '1px solid var(--primary)' : '1px solid var(--border)',
                        background: 'var(--secondary)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <strong style={{ fontSize: '13px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {c.subject}
                        </strong>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            padding: '2px 7px',
                            borderRadius: '999px',
                            border: '1px solid var(--border)',
                            color: c.status === 'sent' ? 'var(--primary)' : 'var(--text-secondary)',
                            flexShrink: 0,
                          }}
                        >
                          {c.status}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                        Audience: {c.audience === 'participants' ? 'Battle Participants' : 'All Students'}
                        {c.status === 'sent' ? ` · Sent ${c.sent_count}, Failed ${c.failed_count}` : ''}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
                        <button
                          type="button"
                          onClick={() => handleEditCampaign(c)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '4px 9px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            background: 'var(--card)',
                            color: 'var(--text-primary)',
                            cursor: 'pointer',
                          }}
                        >
                          <Edit3 size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === 'delete'}
                          onClick={() => handleDeleteCampaign(c.id)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '4px 9px',
                            borderRadius: '6px',
                            border: '1px solid var(--border)',
                            background: 'var(--card)',
                            color: 'var(--destructive)',
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
    </div>
  );
}

