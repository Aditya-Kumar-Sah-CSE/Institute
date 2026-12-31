import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const registerHooksFn = (nodeModule as unknown as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (spec: string, ctx: { parentURL?: string }) => unknown
    ) => unknown;
  }) => void;
}).registerHooks;

registerHooksFn?.({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (fs.existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { extractBrevoCampaignStats, maskEmailAddress } = await import('../src/lib/email/brevoClient');
const { withHiddenPreviewScrollbars } = await import('../src/lib/email/sanitize');
const {
  reconcileCampaignRecords,
  resolveAnalyticsDateRange,
} = await import('../src/lib/email/analyticsDashboard');

test('resolveAnalyticsDateRange computes IST today, 7d, 30d, and previous equivalent window', () => {
  const now = new Date('2026-12-31T12:00:00.000Z'); // 2026-12-31 17:30 IST

  const today = resolveAnalyticsDateRange({ preset: 'today' }, now);
  assert.equal(today.startIst, '2026-12-31');
  assert.equal(today.endIst, '2026-12-31');
  assert.equal(today.prevStartIst, '2026-12-30');
  assert.equal(today.prevEndIst, '2026-12-30');
  assert.equal(today.daysCount, 1);

  const last7 = resolveAnalyticsDateRange({ preset: '7d' }, now);
  assert.equal(last7.startIst, '2026-12-25');
  assert.equal(last7.endIst, '2026-12-31');
  assert.equal(last7.prevStartIst, '2026-12-18');
  assert.equal(last7.prevEndIst, '2026-12-24');
  assert.equal(last7.dayKeys.length, 7);

  const customSwapped = resolveAnalyticsDateRange(
    { preset: 'custom', start: '2026-12-29', end: '2026-12-20' },
    now
  );
  assert.equal(customSwapped.startIst, '2026-12-20');
  assert.equal(customSwapped.endIst, '2026-12-29');
  assert.equal(customSwapped.daysCount, 10);
  assert.equal(customSwapped.prevStartIst, '2026-12-10');
  assert.equal(customSwapped.prevEndIst, '2026-12-19');
});

test('maskEmailAddress protects PII by default', () => {
  assert.equal(maskEmailAddress('adityakumarsah8709@gmail.com'), 'ad***@gmail.com');
  assert.equal(maskEmailAddress('ab@example.com'), 'a***@example.com');
  assert.equal(maskEmailAddress('not-an-email'), 'hidden');
});

test('reconcileCampaignRecords merges Brevo #2 and #3 with DB records and drops superseded SMTP rows without double counting', () => {
  const brevoCamps = [
    {
      id: 2,
      name: 'Debuggerzz NY2027 - Existing App Users',
      type: 'classic',
      status: 'queued',
      subject: 'Happy New Year 2027! Keep Coding, Keep Growing!',
      senderName: 'Debuggerzz',
      senderEmail: 'iamsmartlearner4@gmail.com',
      listIds: [6],
      exclusionListIds: [],
      recipientCount: 82,
      scheduledAtUtc: '2026-12-31T18:30:00.000Z',
      scheduledAtIstLabel: '1 Jan 2027, 12:00 am IST',
      createdAtUtc: '2026-12-31T11:34:28.000Z',
      createdAtIstLabel: '31 Dec 2026, 5:04 pm IST',
      modifiedAtUtc: '2026-12-31T11:34:28.000Z',
      hasHtmlContent: true,
      statsAvailable: false,
      sent: 0,
      delivered: 0,
      opens: 0,
      uniqueOpens: 0,
      clicks: 0,
      uniqueClicks: 0,
      hardBounces: 0,
      softBounces: 0,
      unsubscriptions: 0,
      complaints: 0,
    },
    {
      id: 3,
      name: 'Debuggerzz NY2027 - New Students',
      type: 'classic',
      status: 'queued',
      subject: 'Happy New Year 2027! Start Your DSA Journey with Debuggerzz',
      senderName: 'Debuggerzz',
      senderEmail: 'iamsmartlearner4@gmail.com',
      listIds: [7],
      exclusionListIds: [6],
      recipientCount: 90,
      scheduledAtUtc: '2026-12-31T18:30:00.000Z',
      scheduledAtIstLabel: '1 Jan 2027, 12:00 am IST',
      createdAtUtc: '2026-12-31T11:34:29.000Z',
      createdAtIstLabel: '31 Dec 2026, 5:04 pm IST',
      modifiedAtUtc: '2026-12-31T11:34:29.000Z',
      hasHtmlContent: true,
      statsAvailable: false,
      sent: 0,
      delivered: 0,
      opens: 0,
      uniqueOpens: 0,
      clicks: 0,
      uniqueClicks: 0,
      hardBounces: 0,
      softBounces: 0,
      unsubscriptions: 0,
      complaints: 0,
    },
  ];

  const dbCamps = [
    {
      id: 'superseded-uuid',
      topic: 'New Year Note',
      status: 'cancelled',
      total_targeted: 75,
      audience_filter: { supersededBy: 'brevo_native_campaigns' },
    },
    {
      id: 'camp-a-uuid',
      topic: 'New Year 2027 - Existing App Users',
      status: 'scheduled',
      total_targeted: 82,
      audience_filter: { brevoCampaignId: 2 },
    },
    {
      id: 'camp-b-uuid',
      topic: 'New Year 2027 - New Students',
      status: 'scheduled',
      total_targeted: 90,
      audience_filter: { brevoCampaignId: 3 },
    },
  ];

  const { campaigns, supersededCount } = reconcileCampaignRecords(brevoCamps, dbCamps);
  assert.equal(supersededCount, 1);
  assert.equal(campaigns.length, 2, 'must not duplicate Brevo campaigns paired with DB rows');
  const campA = campaigns.find((c) => c.brevoCampaignId === 2);
  const campB = campaigns.find((c) => c.brevoCampaignId === 3);
  assert.equal(campA?.recipientCount, 82);
  assert.equal(campA?.source, 'reconciled');
  assert.equal(campA?.trackingAvailable, false, 'queued campaign must not fabricate 0% delivered/opened');
  assert.equal(campA?.delivered, null);
  assert.equal(campB?.recipientCount, 90);
  assert.equal(campB?.dbCampaignId, 'camp-b-uuid');
});

test('extractBrevoCampaignStats falls back to campaignStats[] when globalStats are all zeros without double counting', () => {
  const realBrevoPayload = {
    status: 'sent',
    statistics: {
      globalStats: {
        sent: 0,
        delivered: 0,
        uniqueViews: 0,
        viewed: 0,
        uniqueClicks: 0,
        clickers: 0,
        hardBounces: 0,
        softBounces: 0,
        unsubscriptions: 0,
        complaints: 0,
      },
      campaignStats: [
        {
          listId: 6,
          sent: 82,
          delivered: 81,
          uniqueViews: 2,
          viewed: 4,
          uniqueClicks: 0,
          clickers: 0,
          hardBounces: 0,
          softBounces: 1,
          complaints: 0,
          unsubscriptions: 0,
        },
      ],
    },
  };
  const stats = extractBrevoCampaignStats(realBrevoPayload);
  assert.equal(stats.statsAvailable, true);
  assert.equal(stats.sent, 82);
  assert.equal(stats.delivered, 81);
  assert.equal(stats.uniqueOpens, 2);
  assert.equal(stats.opens, 4);
  assert.equal(stats.softBounces, 1);
  assert.equal(stats.hardBounces, 0);

  // When both globalStats and campaignStats are populated, take max (never sum both!)
  const bothPopulated = {
    status: 'sent',
    statistics: {
      globalStats: { sent: 90, delivered: 87, softBounces: 3 },
      campaignStats: [{ sent: 90, delivered: 87, softBounces: 3 }],
    },
  };
  const stats2 = extractBrevoCampaignStats(bothPopulated);
  assert.equal(stats2.sent, 90);
  assert.equal(stats2.delivered, 87);
  assert.equal(stats2.softBounces, 3);
});

test('withHiddenPreviewScrollbars injects preview-only CSS cleanly and idempotently', () => {
  const sample = '<!doctype html><html><head><title>NY</title></head><body><p>Hi</p></body></html>';
  const injected = withHiddenPreviewScrollbars(sample);
  assert.ok(injected.includes('data-preview-no-scrollbar'));
  assert.ok(injected.includes('scrollbar-width:none!important'));
  assert.ok(injected.includes('::-webkit-scrollbar{display:none!important'));
  assert.ok(injected.includes('<p>Hi</p>'));
  assert.equal(withHiddenPreviewScrollbars(injected), injected);
  assert.equal(withHiddenPreviewScrollbars(''), '');
});
