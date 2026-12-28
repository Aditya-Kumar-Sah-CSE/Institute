export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface EmailFooterLinks {
  unsubscribeUrl: string;
  managePreferencesUrl: string;
}

export interface SheetEnrollmentEmailData {
  studentName: string;
  sheetTitle: string;
  sheetId: string;
  totalQuestions: number;
  siteUrl: string;
  links: EmailFooterLinks;
}

export interface DailyProgressEmailData {
  studentName: string;
  dateLabel: string;
  solvedToday: number;
  totalSolvedAcrossSheets: number;
  remainingQuestions: number;
  progressPct: number;
  recentCompleted: Array<{ title: string; sheetTitle: string }>;
  siteUrl: string;
  links: EmailFooterLinks;
}

export interface WeeklySheetProgressItem {
  sheetTitle: string;
  solved: number;
  total: number;
  progressPct: number;
  solvedThisWeek: number;
}

export interface ExternalPlatformWeeklySummary {
  platform: 'LEETCODE' | 'CODEFORCES' | 'CODECHEF';
  handle: string;
  totalSolved: number | null;
  rating: number | null;
  rank: string | null;
  solvedThisWeek: number | null;
  contestsTotal: number | null;
  lastSyncedAt: string | null;
}

export interface WeeklySummaryEmailData {
  studentName: string;
  weekLabel: string;
  totalSolvedThisWeek: number;
  totalEnrolledSheets: number;
  totalSolvedAcrossSheets: number;
  totalQuestionsAcrossSheets: number;
  overallCompletionPct: number;
  dailyActivity: Array<{ label: string; count: number }>;
  bestDayLabel: string | null;
  bestDayCount: number;
  sheetBreakdown: WeeklySheetProgressItem[];
  externalPlatforms: ExternalPlatformWeeklySummary[];
  contestsParticipated: number;
  siteUrl: string;
  links: EmailFooterLinks;
}

export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapEmailLayout(args: {
  preheader: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  links: EmailFooterLinks;
}): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(args.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#0a0a0a;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(args.preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0a0a0a;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#141414;border:1px solid #27272a;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:20px 24px;border-bottom:1px solid #27272a;">
              <span style="display:inline-block;color:#22c55e;font-weight:800;font-size:15px;letter-spacing:0.04em;">DEBUGGERZZ</span>
              <span style="color:#71717a;font-size:12px;margin-left:8px;">Smart Learn</span>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <h1 style="margin:0 0 12px 0;font-size:21px;line-height:1.3;color:#ffffff;">${escapeHtml(args.heading)}</h1>
              ${args.bodyHtml}
              <div style="margin-top:24px;">
                <a href="${escapeHtml(args.ctaUrl)}" style="display:inline-block;background:#22c55e;color:#052e16;font-weight:700;font-size:14px;text-decoration:none;padding:11px 20px;border-radius:8px;">
                  ${escapeHtml(args.ctaLabel)} &rarr;
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;border-top:1px solid #27272a;color:#a1a1aa;font-size:12px;line-height:1.5;">
              <p style="margin:0 0 8px 0;">You received this because you are enrolled in a Debuggerzz coding sheet.</p>
              <a href="${escapeHtml(args.links.managePreferencesUrl)}" style="color:#22c55e;text-decoration:none;margin-right:14px;">Manage email preferences</a>
              <a href="${escapeHtml(args.links.unsubscribeUrl)}" style="color:#a1a1aa;text-decoration:underline;">Unsubscribe</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function statCell(label: string, value: string | number, accent = '#22c55e'): string {
  return `<td width="33%" style="padding:6px;">
    <div style="background:#1c1c1c;border:1px solid #27272a;border-radius:10px;padding:12px;text-align:center;">
      <div style="font-size:20px;font-weight:800;color:${accent};font-variant-numeric:tabular-nums;">${escapeHtml(value)}</div>
      <div style="font-size:11px;color:#a1a1aa;margin-top:4px;text-transform:uppercase;letter-spacing:0.03em;">${escapeHtml(label)}</div>
    </div>
  </td>`;
}

export function buildEnrollmentEmail(data: SheetEnrollmentEmailData): RenderedEmail {
  const safeName = data.studentName || 'Coder';
  const sheetUrl = `${data.siteUrl}/code-arena/sheets/${encodeURIComponent(data.sheetId)}`;
  const motivation =
    'Every expert started with problem #1. Stay consistent, solve one step at a time, and watch your problem-solving skills compound.';

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#d4d4d8;">
      Hi <strong style="color:#fff;">${escapeHtml(safeName)}</strong>, your enrollment is confirmed!
    </p>
    <div style="background:#1c1c1c;border:1px solid rgba(34,197,94,0.35);border-radius:10px;padding:16px;margin:16px 0;">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:#22c55e;font-weight:700;">Enrolled Coding Sheet</div>
      <div style="font-size:17px;font-weight:700;color:#fff;margin-top:4px;">${escapeHtml(data.sheetTitle)}</div>
      <div style="font-size:13px;color:#a1a1aa;margin-top:6px;">Total questions to master: <strong style="color:#fff;">${escapeHtml(data.totalQuestions)}</strong></div>
    </div>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#d4d4d8;">${escapeHtml(motivation)}</p>
  `;

  const subject = `Enrolled: ${data.sheetTitle} (${data.totalQuestions} questions)`;
  const text = [
    `Hi ${safeName},`,
    '',
    `Your enrollment in "${data.sheetTitle}" is confirmed!`,
    `Total questions in this sheet: ${data.totalQuestions}`,
    '',
    motivation,
    '',
    `Start solving: ${sheetUrl}`,
    '',
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapEmailLayout({
      preheader: `Enrollment confirmed for ${data.sheetTitle} — ${data.totalQuestions} questions ready.`,
      heading: `You're enrolled in ${data.sheetTitle}`,
      bodyHtml,
      ctaLabel: 'Start Solving Now',
      ctaUrl: sheetUrl,
      links: data.links,
    }),
    text,
  };
}

export function buildDailyProgressEmail(data: DailyProgressEmailData): RenderedEmail {
  const safeName = data.studentName || 'Coder';
  const sheetsUrl = `${data.siteUrl}/code-arena/sheets`;
  const hasSolved = data.solvedToday > 0;

  const subject = hasSolved
    ? `Daily Progress (${data.dateLabel}): ${data.solvedToday} solved today`
    : `Keep your streak going — ${data.remainingQuestions} questions waiting`;

  const heading = hasSolved
    ? `Great work today, ${safeName}!`
    : `Gentle reminder, ${safeName}`;

  const motivation = hasSolved
    ? "You're doing great! Keep your consistency going. Every problem you solve brings you closer to your goal."
    : 'No pressure — even solving 1 small problem today keeps your momentum alive. Ready for a quick warm-up?';

  const recentHtml =
    hasSolved && data.recentCompleted.length > 0
      ? `<div style="margin-top:18px;">
           <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#22c55e;margin-bottom:8px;">Recently Completed</div>
           <ul style="margin:0;padding-left:18px;color:#d4d4d8;font-size:13px;line-height:1.7;">
             ${data.recentCompleted
               .slice(0, 6)
               .map(
                 (item) =>
                   `<li><strong style="color:#fff;">${escapeHtml(item.title)}</strong> <span style="color:#a1a1aa;">(${escapeHtml(item.sheetTitle)})</span></li>`
               )
               .join('')}
           </ul>
         </div>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#d4d4d8;">${escapeHtml(motivation)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:10px -6px;">
      <tr>
        ${statCell('Solved Today', data.solvedToday, hasSolved ? '#22c55e' : '#f59e0b')}
        ${statCell('Total Solved', data.totalSolvedAcrossSheets, '#ffffff')}
        ${statCell('Remaining', data.remainingQuestions, '#a1a1aa')}
      </tr>
    </table>
    <div style="margin:14px 0 4px 0;font-size:12px;color:#a1a1aa;">Overall sheet progress: <strong style="color:#22c55e;">${escapeHtml(data.progressPct)}%</strong></div>
    <div style="width:100%;height:8px;background:#27272a;border-radius:999px;overflow:hidden;">
      <div style="width:${Math.min(100, Math.max(0, data.progressPct))}%;height:100%;background:#22c55e;"></div>
    </div>
    ${recentHtml}
  `;

  const textLines = [
    `Hi ${safeName} (${data.dateLabel}),`,
    '',
    motivation,
    '',
    `Solved today: ${data.solvedToday}`,
    `Total solved across enrolled sheets: ${data.totalSolvedAcrossSheets}`,
    `Remaining questions: ${data.remainingQuestions}`,
    `Progress: ${data.progressPct}%`,
  ];
  if (hasSolved && data.recentCompleted.length > 0) {
    textLines.push('', 'Recently completed:');
    data.recentCompleted.slice(0, 6).forEach((item) => {
      textLines.push(`- ${item.title} (${item.sheetTitle})`);
    });
  }
  textLines.push(
    '',
    `Open Coding Sheets: ${sheetsUrl}`,
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`
  );

  return {
    subject,
    html: wrapEmailLayout({
      preheader: hasSolved
        ? `${data.solvedToday} solved today — ${data.progressPct}% overall progress.`
        : `Take 15 minutes for one question today. ${data.remainingQuestions} remaining.`,
      heading,
      bodyHtml,
      ctaLabel: hasSolved ? 'Continue Solving' : 'Solve One Question',
      ctaUrl: sheetsUrl,
      links: data.links,
    }),
    text: textLines.join('\n'),
  };
}

export function buildWeeklySummaryEmail(data: WeeklySummaryEmailData): RenderedEmail {
  const safeName = data.studentName || 'Coder';
  const profileUrl = `${data.siteUrl}/code-arena/profile`;
  const maxDayCount = Math.max(1, ...data.dailyActivity.map((d) => d.count));

  const activityBarsHtml = data.dailyActivity
    .map((day) => {
      const pct = day.count > 0 ? Math.max(14, Math.round((day.count / maxDayCount) * 100)) : 4;
      const color = day.count > 0 ? '#22c55e' : '#27272a';
      return `<td width="14.28%" style="vertical-align:bottom;text-align:center;padding:0 3px;">
        <div style="font-size:10px;color:#d4d4d8;margin-bottom:4px;">${day.count}</div>
        <div style="height:56px;display:flex;align-items:flex-end;justify-content:center;">
          <div style="width:100%;height:${pct}%;background:${color};border-radius:4px 4px 0 0;"></div>
        </div>
        <div style="font-size:10px;color:#a1a1aa;margin-top:4px;">${escapeHtml(day.label)}</div>
      </td>`;
    })
    .join('');

  const sheetRowsHtml = data.sheetBreakdown
    .map(
      (s) => `<tr>
        <td style="padding:8px 6px;border-bottom:1px solid #27272a;font-size:13px;color:#ffffff;">${escapeHtml(s.sheetTitle)}</td>
        <td style="padding:8px 6px;border-bottom:1px solid #27272a;font-size:12px;color:#22c55e;text-align:right;white-space:nowrap;">+${escapeHtml(s.solvedThisWeek)} wk</td>
        <td style="padding:8px 6px;border-bottom:1px solid #27272a;font-size:12px;color:#d4d4d8;text-align:right;white-space:nowrap;">${escapeHtml(s.solved)}/${escapeHtml(s.total)} (${escapeHtml(s.progressPct)}%)</td>
      </tr>`
    )
    .join('');

  const externalHtml =
    data.externalPlatforms.length > 0
      ? `<div style="margin-top:20px;">
           <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#f59e0b;margin-bottom:8px;">External Coding Platforms (Tracked Separately)</div>
           <p style="margin:0 0 8px 0;font-size:11px;color:#a1a1aa;">Counts below are kept separate from Smart Learn sheet totals to avoid double-counting overlapping problems.</p>
           <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
             ${data.externalPlatforms
               .map(
                 (p) => `<tr>
                   <td style="padding:6px;border-bottom:1px solid #27272a;font-size:12px;color:#fff;"><strong>${escapeHtml(p.platform)}</strong> <span style="color:#a1a1aa;">@${escapeHtml(p.handle)}</span></td>
                   <td style="padding:6px;border-bottom:1px solid #27272a;font-size:12px;color:#d4d4d8;text-align:right;">
                     ${p.totalSolved !== null ? `${escapeHtml(p.totalSolved)} solved` : 'N/A'}
                     ${p.rating !== null ? ` · Rating ${escapeHtml(p.rating)}` : ''}
                     ${p.contestsTotal !== null ? ` · ${escapeHtml(p.contestsTotal)} contests` : ''}
                   </td>
                 </tr>`
               )
               .join('')}
           </table>
         </div>`
      : '';

  const achievementLine =
    data.totalSolvedThisWeek >= 15
      ? 'Strong week — you hit high consistency across your sheets!'
      : data.totalSolvedThisWeek > 0
        ? 'Solid progress this week. Aim for +2 more problems next week!'
        : 'New week, fresh slate — pick one sheet and kick off Monday with a single win.';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:13px;color:#a1a1aa;">Week of ${escapeHtml(data.weekLabel)} · ${escapeHtml(data.totalEnrolledSheets)} enrolled sheet(s)</p>
    <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#d4d4d8;">${escapeHtml(achievementLine)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:10px -6px;">
      <tr>
        ${statCell('Sheet Solved (Wk)', data.totalSolvedThisWeek, '#22c55e')}
        ${statCell('Overall Complete', `${data.overallCompletionPct}%`, '#ffffff')}
        ${statCell('Contests', data.contestsParticipated, '#f59e0b')}
      </tr>
    </table>
    <div style="margin-top:16px;background:#1c1c1c;border:1px solid #27272a;border-radius:10px;padding:12px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#a1a1aa;margin-bottom:8px;">
        Daily Sheet Activity ${data.bestDayLabel && data.bestDayCount > 0 ? `· Best: ${escapeHtml(data.bestDayLabel)} (${escapeHtml(data.bestDayCount)})` : ''}
      </div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>${activityBarsHtml}</tr>
      </table>
    </div>
    ${
      sheetRowsHtml
        ? `<div style="margin-top:18px;">
             <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#22c55e;margin-bottom:6px;">Sheet-wise Progress (Smart Learn)</div>
             <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${sheetRowsHtml}</table>
           </div>`
        : ''
    }
    ${externalHtml}
  `;

  const textLines = [
    `Weekly Progress Summary (${data.weekLabel}) — Hi ${safeName},`,
    '',
    achievementLine,
    '',
    `Smart Learn sheet questions solved this week: ${data.totalSolvedThisWeek}`,
    `Total enrolled sheets: ${data.totalEnrolledSheets}`,
    `Overall completion: ${data.totalSolvedAcrossSheets}/${data.totalQuestionsAcrossSheets} (${data.overallCompletionPct}%)`,
    data.bestDayLabel && data.bestDayCount > 0
      ? `Best-performing day: ${data.bestDayLabel} (${data.bestDayCount} solved)`
      : 'Best-performing day: No sheet solves logged this week',
    `Contests participated: ${data.contestsParticipated}`,
    '',
    'Sheet-wise progress:',
    ...data.sheetBreakdown.map(
      (s) => `- ${s.sheetTitle}: +${s.solvedThisWeek} this week (${s.solved}/${s.total}, ${s.progressPct}%)`
    ),
  ];

  if (data.externalPlatforms.length > 0) {
    textLines.push('', 'External Platforms (kept separate to avoid double-counting):');
    data.externalPlatforms.forEach((p) => {
      textLines.push(
        `- ${p.platform} (@${p.handle}): ${p.totalSolved ?? 'N/A'} solved, rating ${p.rating ?? 'N/A'}, contests ${p.contestsTotal ?? 'N/A'}`
      );
    });
  }

  textLines.push(
    '',
    `View coding profile: ${profileUrl}`,
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`
  );

  return {
    subject: `Weekly Summary (${data.weekLabel}): ${data.totalSolvedThisWeek} solved across ${data.totalEnrolledSheets} sheets`,
    html: wrapEmailLayout({
      preheader: `${data.totalSolvedThisWeek} sheet solves this week · ${data.overallCompletionPct}% overall.`,
      heading: `Your Weekly Coding Summary`,
      bodyHtml,
      ctaLabel: 'Open Coding Profile',
      ctaUrl: profileUrl,
      links: data.links,
    }),
    text: textLines.join('\n'),
  };
}

