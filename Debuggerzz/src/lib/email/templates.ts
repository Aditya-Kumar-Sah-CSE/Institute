import { sanitizeEmailHtml, stripHtmlToText } from './sanitize';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface EmailFooterLinks {
  unsubscribeUrl: string;
  managePreferencesUrl: string;
}

export interface CodingBattleEmailData {
  studentName: string;
  subject: string;
  heading: string;
  bodyText: string;
  battleTitle?: string | null;
  battleStartIstLabel?: string | null;
  durationMinutes?: number | null;
  joinCode?: string | null;
  ctaLabel: string;
  ctaUrl: string;
  siteUrl?: string;
  links: EmailFooterLinks;
}

export interface CustomCampaignEmailData {
  recipientName: string;
  topic?: string | null;
  subject: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  siteUrl?: string;
  links: EmailFooterLinks;
}

export type BattleLifecycleEvent =
  | 'battle_invitation'
  | 'battle_reminder'
  | 'battle_registration'
  | 'battle_start'
  | 'battle_result'
  | 'battle_winner';

export interface BattleLifecycleEmailData {
  eventType: BattleLifecycleEvent;
  studentName: string;
  battleTitle: string;
  battleStartIstLabel?: string | null;
  durationMinutes?: number | null;
  joinCode?: string | null;
  rank?: number | null;
  score?: number | null;
  solvedCount?: number | null;
  siteUrl: string;
  links: EmailFooterLinks;
}

export interface SheetEnrollmentEmailData {
  studentName: string;
  sheetTitle: string;
  sheetId: string;
  sheetSlug?: string | null;
  totalQuestions: number;
  enrolledDateLabel?: string;
  siteUrl: string;
  links: EmailFooterLinks;
}

export interface CourseEnrollmentEmailData {
  studentName: string;
  courseTitle: string;
  courseId: string;
  totalLessons: number;
  enrolledDateLabel: string;
  siteUrl: string;
  links: EmailFooterLinks;
}

export interface DailyCourseProgressItem {
  courseTitle: string;
  courseUrl: string;
  completedLessons: number;
  totalLessons: number;
  pendingLessons: number;
  progressPct: number;
  latestActivityLabel: string | null;
}

export interface DailySheetProgressItem {
  sheetTitle: string;
  sheetUrl: string;
  leaderboardUrl?: string | null;
  totalQuestions: number;
  solvedQuestions: number;
  remainingQuestions: number;
  progressPct: number;
  recentSolved: string[];
  leaderboardRank?: number | null;
  totalSolvers?: number | null;
}

export interface WeeklyContestCardItem {
  title: string;
  platform: string;
  startTimeIstLabel: string;
  startTimeMs?: number;
  registerUrl: string;
  registrationStatus: string;
  deadlineLabel?: string | null;
}

export interface ContestPerformanceItem {
  title: string;
  platform: string;
  dateTimeIstLabel: string | null;
  participationStatus: string;
  rank: number | null;
  participantsCount: number | null;
  score: number | null;
  rating: number | null;
  contestUrl: string | null;
  leaderboardUrl: string | null;
  actionLabel?: string;
}

export interface DailyStudentReportEmailData {
  studentName: string;
  dateLabel: string;
  windowLabelIst?: string;
  activitySummary: string;
  courses?: DailyCourseProgressItem[]; // Deprecated for daily report (intentionally not rendered)
  sheets: DailySheetProgressItem[];
  contests: WeeklyContestCardItem[];
  contestPerformance?: ContestPerformanceItem[];
  hasContestRank?: boolean;
  solvedLast24h?: number;
  solvedToday: number;
  totalSolvedAcrossSheets: number;
  remainingAcrossSheets: number;
  overallSheetProgressPct: number;
  recentCompleted: Array<{ title: string; sheetTitle: string }>;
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

export interface WeeklyCourseProgressItem {
  courseTitle: string;
  completedLessons: number;
  totalLessons: number;
  progressPct: number;
  completedThisWeek: number;
  isCompleted: boolean;
}

export interface WeeklyBadgeItem {
  name: string;
  description: string | null;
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
  totalAttemptedThisWeek?: number;
  totalEnrolledSheets: number;
  totalSolvedAcrossSheets: number;
  totalQuestionsAcrossSheets: number;
  overallCompletionPct: number;
  dailyActivity: Array<{ label: string; count: number }>;
  bestDayLabel: string | null;
  bestDayCount: number;
  sheetBreakdown: WeeklySheetProgressItem[];
  courseBreakdown?: WeeklyCourseProgressItem[];
  coursesProgressedCount?: number;
  coursesCompletedCount?: number;
  sheetsProgressedCount?: number;
  sheetsCompletedCount?: number;
  badgesEarnedThisWeek?: WeeklyBadgeItem[];
  weeklyXpEarned?: number | null;
  lifetimeXp?: number | null;
  currentRank?: number | null;
  previousWeekRank?: number | null;
  bestAchievement?: string | null;
  nextGoals?: string[];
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

// Strict Debuggerzz email palette: White / Black / Green / pure neutral Gray (zero blue/purple tint)
const COLORS = {
  bg: '#f5f5f5',
  card: '#ffffff',
  surface: '#fafafa',
  border: '#e5e5e5',
  text: '#111111',
  muted: '#525252',
  subtle: '#737373',
  headerBg: '#0a0a0a',
  green: '#15803d',
  greenBright: '#22c55e',
  greenSoft: '#f0fdf4',
  greenBorder: '#bbf7d0',
  barTrack: '#e5e5e5',
};

function resolveCanonicalFooterHost(siteUrl: string): string {
  try {
    return new URL(siteUrl).hostname;
  } catch {
    return 'institute-ashen.vercel.app';
  }
}

function wrapEmailLayout(args: {
  preheader: string;
  heading: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaUrl: string;
  links: EmailFooterLinks;
  siteUrl?: string;
  headerBadge?: string;
}): string {
  const rawSiteUrl = (args.siteUrl || 'https://institute-ashen.vercel.app').replace(/\/+$/, '');
  const canonicalUrl = rawSiteUrl.startsWith('https://') ? rawSiteUrl : 'https://institute-ashen.vercel.app';
  const footerHost = resolveCanonicalFooterHost(canonicalUrl);
  const logoUrl = 'https://institute-ashen.vercel.app/images/debuggerzz-logo.png';
  const badgeText = args.headerBadge || 'Learning Platform';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escapeHtml(args.heading)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .em-outer { padding: 8px 4px !important; }
      .em-card { border-radius: 10px !important; }
      .em-header { padding: 12px 14px !important; }
      .em-logo { width: 30px !important; height: 30px !important; }
      .em-brand { font-size: 13px !important; }
      .em-badge { font-size: 10px !important; }
      .em-open-btn { padding: 6px 9px !important; font-size: 11px !important; }
      .em-body { padding: 16px 14px !important; }
      .em-h1 { font-size: 18px !important; line-height: 1.3 !important; }
      .em-stat-td { padding: 2px !important; }
      .em-stat-box { padding: 8px 4px !important; }
      .em-stat-val { font-size: 16px !important; }
      .em-stat-lbl { font-size: 9px !important; }
      .em-card-item { padding: 10px 11px !important; }
      .em-cta { display: block !important; text-align: center !important; padding: 11px 16px !important; }
      .em-pill-btn { padding: 6px 11px !important; font-size: 11.5px !important; }
      .em-footer { padding: 14px !important; font-size: 11.5px !important; }
      .em-tbl-cell { padding: 6px 3px !important; font-size: 11px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${COLORS.bg};color:${COLORS.text};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(args.preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="em-outer" style="background:${COLORS.bg};padding:18px 8px;width:100%;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="em-card" style="width:100%;max-width:600px;background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:12px;overflow:hidden;table-layout:fixed;">
          <tr>
            <td class="em-header" style="padding:14px 20px;background:${COLORS.headerBg};">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;min-width:0;">
                    <a href="${escapeHtml(canonicalUrl)}" style="text-decoration:none;display:inline-block;">
                      <table role="presentation" cellspacing="0" cellpadding="0">
                        <tr>
                          <td style="vertical-align:middle;padding-right:8px;">
                            <img src="${logoUrl}" alt="Debuggerzz" width="34" height="34" class="em-logo" style="display:block;width:34px;height:34px;border-radius:50%;background:#ffffff;border:1px solid ${COLORS.greenBright};object-fit:cover;" />
                          </td>
                          <td style="vertical-align:middle;">
                            <div class="em-brand" style="color:${COLORS.greenBright};font-weight:800;font-size:15px;letter-spacing:0.05em;line-height:1.15;">DEBUGGERZZ</div>
                            <div class="em-badge" style="color:#a3a3a3;font-size:11px;line-height:1.2;margin-top:2px;">${escapeHtml(badgeText)}</div>
                          </td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;padding-left:8px;">
                    <a href="${escapeHtml(canonicalUrl)}" class="em-open-btn" style="display:inline-block;background:${COLORS.greenBright};color:${COLORS.headerBg};font-weight:700;font-size:12px;text-decoration:none;padding:7px 11px;border-radius:6px;">Open App &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="em-body" style="padding:22px 20px;word-wrap:break-word;overflow-wrap:anywhere;">
              <h1 class="em-h1" style="margin:0 0 12px 0;font-size:20px;line-height:1.3;color:${COLORS.text};">${escapeHtml(args.heading)}</h1>
              ${args.bodyHtml}
              <div style="margin-top:22px;">
                <a href="${escapeHtml(args.ctaUrl)}" class="em-cta" style="display:inline-block;background:${COLORS.green};color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:11px 20px;border-radius:8px;">
                  ${escapeHtml(args.ctaLabel)} &rarr;
                </a>
              </div>
            </td>
          </tr>
          <tr>
            <td class="em-footer" style="padding:16px 20px;background:${COLORS.surface};border-top:1px solid ${COLORS.border};color:${COLORS.subtle};font-size:12px;line-height:1.6;word-wrap:break-word;overflow-wrap:anywhere;">
              <p style="margin:0 0 6px 0;color:${COLORS.muted};font-weight:600;">
                Debuggerzz · <a href="${escapeHtml(canonicalUrl)}" style="color:${COLORS.green};text-decoration:none;">${escapeHtml(footerHost)}</a>
              </p>
              <p style="margin:0 0 8px 0;">You received this email because of your Debuggerzz account or enrollment settings.</p>
              <a href="${escapeHtml(args.links.managePreferencesUrl)}" style="color:${COLORS.green};font-weight:600;text-decoration:none;margin-right:14px;display:inline-block;">Manage email preferences</a>
              <a href="${escapeHtml(args.links.unsubscribeUrl)}" style="color:${COLORS.subtle};text-decoration:underline;display:inline-block;">Unsubscribe</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function statCell(label: string, value: string | number, accent = COLORS.green): string {
  return `<td width="33.33%" class="em-stat-td" style="padding:3px;vertical-align:top;">
    <div class="em-stat-box" style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:10px 6px;text-align:center;">
      <div class="em-stat-val" style="font-size:18px;font-weight:800;color:${accent};font-variant-numeric:tabular-nums;line-height:1.2;">${escapeHtml(value)}</div>
      <div class="em-stat-lbl" style="font-size:10px;color:${COLORS.subtle};margin-top:3px;text-transform:uppercase;letter-spacing:0.03em;line-height:1.25;">${escapeHtml(label)}</div>
    </div>
  </td>`;
}

function progressBar(pct: number): string {
  const clamped = Math.min(100, Math.max(0, Math.round(pct)));
  return `<div style="width:100%;height:7px;background:${COLORS.barTrack};border-radius:999px;overflow:hidden;margin-top:6px;">
    <div style="width:${clamped}%;height:100%;background:${COLORS.green};"></div>
  </div>`;
}

function sectionHeader(title: string): string {
  return `<div style="margin:20px 0 8px 0;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;color:${COLORS.green};border-bottom:1px solid ${COLORS.border};padding-bottom:5px;">${escapeHtml(title)}</div>`;
}

export function buildEnrollmentEmail(data: SheetEnrollmentEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const ref = encodeURIComponent(data.sheetSlug || data.sheetId);
  const sheetUrl = `${data.siteUrl}/code-arena/sheets/${ref}`;
  const motivation =
    'Every consistent session compounds. Start with one problem today and keep your momentum steady.';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">
      Hi <strong style="color:${COLORS.text};">${escapeHtml(safeName)}</strong>, your coding sheet enrollment is confirmed!
    </p>
    <div style="background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:10px;padding:15px;margin:14px 0;">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:${COLORS.green};font-weight:700;">Coding Sheet Enrolled</div>
      <div style="font-size:17px;font-weight:700;color:${COLORS.text};margin-top:4px;">${escapeHtml(data.sheetTitle)}</div>
      <div style="font-size:13px;color:${COLORS.muted};margin-top:6px;">
        Total questions: <strong style="color:${COLORS.text};">${escapeHtml(data.totalQuestions)}</strong>
        ${data.enrolledDateLabel ? ` · Enrolled: <strong style="color:${COLORS.text};">${escapeHtml(data.enrolledDateLabel)}</strong>` : ''}
      </div>
    </div>
    <p style="margin:0;font-size:14px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(motivation)}</p>
  `;

  return {
    subject: `Enrolled: ${data.sheetTitle} (${data.totalQuestions} questions)`,
    html: wrapEmailLayout({
      preheader: `Enrollment confirmed for ${data.sheetTitle} — ${data.totalQuestions} questions ready.`,
      heading: `You're enrolled in ${data.sheetTitle}`,
      bodyHtml,
      ctaLabel: 'Start Sheet',
      ctaUrl: sheetUrl,
      links: data.links,
    }),
    text: [
      `Hi ${safeName},`,
      '',
      `Your enrollment in "${data.sheetTitle}" is confirmed!`,
      `Total questions: ${data.totalQuestions}`,
      data.enrolledDateLabel ? `Enrolled on: ${data.enrolledDateLabel}` : '',
      '',
      motivation,
      '',
      `Start Sheet: ${sheetUrl}`,
      `Manage preferences: ${data.links.managePreferencesUrl}`,
      `Unsubscribe: ${data.links.unsubscribeUrl}`,
    ].filter(Boolean).join('\n'),
  };
}

export function buildCourseEnrollmentEmail(data: CourseEnrollmentEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const courseUrl = `${data.siteUrl}/courses/${encodeURIComponent(data.courseId)}`;

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">
      Hi <strong style="color:${COLORS.text};">${escapeHtml(safeName)}</strong>, your course enrollment is confirmed!
    </p>
    <div style="background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:10px;padding:15px;margin:14px 0;">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:${COLORS.green};font-weight:700;">Course Enrolled</div>
      <div style="font-size:17px;font-weight:700;color:${COLORS.text};margin-top:4px;">${escapeHtml(data.courseTitle)}</div>
      <div style="font-size:13px;color:${COLORS.muted};margin-top:6px;">
        Lessons: <strong style="color:${COLORS.text};">${escapeHtml(data.totalLessons)}</strong>
        · Enrolled: <strong style="color:${COLORS.text};">${escapeHtml(data.enrolledDateLabel)}</strong>
      </div>
    </div>
    <p style="margin:0;font-size:14px;line-height:1.6;color:${COLORS.muted};">Jump into lesson 1 whenever you are ready and track your progress directly on Debuggerzz.</p>
  `;

  return {
    subject: `Enrolled: ${data.courseTitle}`,
    html: wrapEmailLayout({
      preheader: `Enrollment confirmed for ${data.courseTitle}.`,
      heading: `You're enrolled in ${data.courseTitle}`,
      bodyHtml,
      ctaLabel: 'Open Course',
      ctaUrl: courseUrl,
      links: data.links,
    }),
    text: [
      `Hi ${safeName},`,
      '',
      `Your enrollment in "${data.courseTitle}" is confirmed!`,
      `Lessons: ${data.totalLessons}`,
      `Enrolled on: ${data.enrolledDateLabel}`,
      '',
      `Open Course: ${courseUrl}`,
      `Manage preferences: ${data.links.managePreferencesUrl}`,
      `Unsubscribe: ${data.links.unsubscribeUrl}`,
    ].join('\n'),
  };
}

export function buildDailyStudentReportEmail(data: DailyStudentReportEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const sheetsHomeUrl = `${data.siteUrl}/code-arena/sheets`;
  const arenaUrl = `${data.siteUrl}/code-arena`;
  const solvedCount = typeof data.solvedLast24h === 'number' ? data.solvedLast24h : data.solvedToday;
  const hasSolved = solvedCount > 0;
  const hasSheets = data.sheets.length > 0;
  const todayContests = data.contests || [];

  const rankedSheetRanks = data.sheets
    .map((s) => (typeof s.leaderboardRank === 'number' && s.leaderboardRank > 0 ? { title: s.sheetTitle, rank: s.leaderboardRank } : null))
    .filter((x): x is { title: string; rank: number } => Boolean(x))
    .sort((a, b) => a.rank - b.rank);
  const bestSheetRank = rankedSheetRanks[0] || null;

  const subject = hasSolved
    ? `Daily Learning Report (${data.dateLabel}): ${solvedCount} solved in last 24h`
    : `Daily Learning Report (${data.dateLabel}): Ready for today's streak`;

  const motivation = hasSolved
    ? bestSheetRank
      ? `Great work! You solved ${solvedCount} question${solvedCount === 1 ? '' : 's'} in the last 24 hours and hold #${bestSheetRank.rank} on ${bestSheetRank.title}. Keep solving daily to stay ahead!`
      : `Great work! You solved ${solvedCount} question${solvedCount === 1 ? '' : 's'} in the last 24 hours. Keep solving consistently and climb your coding sheet leaderboards!`
    : bestSheetRank
      ? `You hold #${bestSheetRank.rank} on ${bestSheetRank.title}. Solve a question today to protect and improve your leaderboard position!`
      : 'Every expert started with their first problem. Start solving today, build a consistent habit, and enter your sheet leaderboard!';

  const sheetsHtml = hasSheets
    ? `${sectionHeader('My Coding Sheets')}
       ${data.sheets
         .map((s) => {
           const lbUrl = s.leaderboardUrl || s.sheetUrl;
           const hasRank = typeof s.leaderboardRank === 'number' && s.leaderboardRank > 0;
           const rankBlock = hasRank
             ? `<div style="margin-top:8px;padding:7px 10px;background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:6px;font-size:12.5px;color:${COLORS.text};">
                  🏆 Sheet Leaderboard Rank: <strong style="color:${COLORS.green};">#${escapeHtml(s.leaderboardRank)}</strong>${s.totalSolvers && s.totalSolvers > 0 ? ` <span style="color:${COLORS.subtle};font-size:11.5px;">of ${escapeHtml(s.totalSolvers)} solver${s.totalSolvers === 1 ? '' : 's'}</span>` : ''}
                </div>`
             : `<div style="margin-top:8px;padding:7px 10px;background:${COLORS.card};border:1px solid ${COLORS.border};border-radius:6px;font-size:12px;color:${COLORS.muted};">
                  Not ranked yet. Start solving questions to enter this sheet's leaderboard!
                </div>`;
           return `<div class="em-card-item" style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;margin-bottom:9px;">
             <div style="font-size:13.5px;font-weight:800;color:${COLORS.text};text-transform:uppercase;letter-spacing:0.02em;">${escapeHtml(s.sheetTitle)}</div>
             <div style="font-size:12px;color:${COLORS.muted};margin-top:4px;">
               <strong style="color:${COLORS.text};">${escapeHtml(s.solvedQuestions)} / ${escapeHtml(s.totalQuestions)}</strong> solved | <strong>${escapeHtml(s.progressPct)}%</strong> completed
             </div>
             ${progressBar(s.progressPct)}
             ${
               s.recentSolved.length > 0
                 ? `<div style="font-size:11px;color:${COLORS.subtle};margin-top:6px;">Recent: ${s.recentSolved.slice(0, 3).map((t) => escapeHtml(t)).join(', ')}</div>`
                 : ''
             }
             ${rankBlock}
             <div style="margin-top:9px;">
               <a href="${escapeHtml(s.sheetUrl)}" class="em-pill-btn" style="display:inline-block;font-size:12px;font-weight:700;color:#ffffff;text-decoration:none;background:${COLORS.green};padding:6px 11px;border-radius:6px;margin-right:8px;">Continue Sheet &rarr;</a>
               ${hasRank ? `<a href="${escapeHtml(lbUrl)}" class="em-pill-btn" style="display:inline-block;font-size:12px;font-weight:700;color:${COLORS.green};text-decoration:none;border:1px solid ${COLORS.greenBorder};background:${COLORS.greenSoft};padding:5px 10px;border-radius:6px;">View Leaderboard &rarr;</a>` : ''}
             </div>
           </div>`;
         })
         .join('')}`
    : '';

  // TODAY ONLY contest section — hidden completely when no contest is scheduled today in IST
  const contestSectionHtml =
    todayContests.length > 0
      ? `${sectionHeader("Today's Contests")}
         ${todayContests
           .map(
             (ct) => `<div class="em-card-item" style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;margin-bottom:8px;">
               <div style="font-size:13.5px;font-weight:700;color:${COLORS.text};">${escapeHtml(ct.title)} <span style="font-size:11px;font-weight:600;color:${COLORS.subtle};">· ${escapeHtml(ct.platform)}</span></div>
               <div style="font-size:12px;color:${COLORS.muted};margin-top:4px;">
                 Start: <strong style="color:${COLORS.text};">${escapeHtml(ct.startTimeIstLabel)}</strong> · ${escapeHtml(ct.registrationStatus)}
               </div>
               <div style="margin-top:8px;">
                 <a href="${escapeHtml(ct.registerUrl)}" class="em-pill-btn" style="display:inline-block;font-size:12px;font-weight:700;color:#ffffff;text-decoration:none;background:${COLORS.headerBg};padding:5px 11px;border-radius:6px;margin-right:8px;">Register Now</a>
                 <a href="${escapeHtml(arenaUrl)}" style="display:inline-block;font-size:12px;font-weight:700;color:${COLORS.green};text-decoration:none;">Open Contest &rarr;</a>
               </div>
             </div>`
           )
           .join('')}`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 8px 0;font-size:14px;line-height:1.55;color:${COLORS.muted};">
      Good morning <strong style="color:${COLORS.text};">${escapeHtml(safeName)}</strong> (${escapeHtml(data.dateLabel)}).
      ${data.windowLabelIst ? `<span style="color:${COLORS.subtle};font-size:12px;">Rolling 24h window: ${escapeHtml(data.windowLabelIst)}</span>` : ''}
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:10px 0;table-layout:fixed;">
      <tr>
        ${statCell('Questions Solved (Last 24 Hours)', solvedCount, COLORS.green)}
        ${statCell('Total Sheet Solved', data.totalSolvedAcrossSheets, COLORS.text)}
        ${statCell('Remaining Questions', data.remainingAcrossSheets, COLORS.muted)}
      </tr>
    </table>
    ${sheetsHtml}
    ${contestSectionHtml}
    <div style="margin-top:18px;background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:8px;padding:12px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:${COLORS.green};margin-bottom:4px;">Daily Motivation</div>
      <div style="font-size:13px;line-height:1.55;color:${COLORS.text};">${escapeHtml(motivation)}</div>
    </div>
  `;

  const textLines = [
    `Good morning ${safeName} (${data.dateLabel})`,
    data.windowLabelIst ? `Window: ${data.windowLabelIst}` : '',
    `Questions Solved (Last 24 Hours): ${solvedCount}`,
    `Total Sheet Solved: ${data.totalSolvedAcrossSheets}`,
    `Remaining Questions: ${data.remainingAcrossSheets}`,
    '',
  ].filter((l, idx, arr) => l !== '' || arr[idx - 1] !== '');

  if (hasSheets) {
    textLines.push('MY CODING SHEETS:');
    data.sheets.forEach((s) => {
      const rankLine =
        typeof s.leaderboardRank === 'number' && s.leaderboardRank > 0
          ? `  Sheet Leaderboard Rank: #${s.leaderboardRank}${s.totalSolvers ? ` of ${s.totalSolvers}` : ''}`
          : "  Not ranked yet. Start solving questions to enter this sheet's leaderboard!";
      textLines.push(`- ${s.sheetTitle}: ${s.solvedQuestions} / ${s.totalQuestions} solved | ${s.progressPct}% completed`);
      textLines.push(rankLine);
      textLines.push(`  Continue Sheet: ${s.sheetUrl}`);
    });
    textLines.push('');
  }

  if (todayContests.length > 0) {
    textLines.push("TODAY'S CONTESTS:");
    todayContests.forEach((ct) => {
      textLines.push(`- ${ct.title} (${ct.platform}) · ${ct.startTimeIstLabel} -> ${ct.registerUrl}`);
    });
    textLines.push('');
  }

  textLines.push(
    motivation,
    '',
    `Open Coding Sheets: ${sheetsHomeUrl}`,
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`
  );

  return {
    subject,
    html: wrapEmailLayout({
      preheader: `${solvedCount} solved in last 24h · ${data.remainingAcrossSheets} remaining across coding sheets.`,
      heading: `Good morning, ${safeName}`,
      bodyHtml,
      ctaLabel: 'Continue Solving',
      ctaUrl: hasSheets ? data.sheets[0].sheetUrl : sheetsHomeUrl,
      links: data.links,
      siteUrl: data.siteUrl,
      headerBadge: 'Daily Report',
    }),
    text: textLines.join('\n'),
  };
}

/**
 * Backwards-compatible wrapper used by existing callers/tests.
 */
export function buildDailyProgressEmail(data: DailyProgressEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const sheetsUrl = `${data.siteUrl}/code-arena/sheets`;
  const hasSolved = data.solvedToday > 0;
  const motivation = hasSolved
    ? "You're doing great! Keep your consistency going. Every problem you solve brings you closer to your goal."
    : 'Gentle reminder — even solving 1 small problem today keeps your momentum alive.';

  const recentHtml =
    hasSolved && data.recentCompleted.length > 0
      ? `${sectionHeader('Recently Completed')}
         <ul style="margin:0;padding-left:18px;color:${COLORS.muted};font-size:13px;line-height:1.7;">
           ${data.recentCompleted
             .slice(0, 6)
             .map(
               (item) =>
                 `<li><strong style="color:${COLORS.text};">${escapeHtml(item.title)}</strong> <span style="color:${COLORS.subtle};">(${escapeHtml(item.sheetTitle)})</span></li>`
             )
             .join('')}
         </ul>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(motivation)}</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:10px 0;table-layout:fixed;">
      <tr>
        ${statCell('Solved Today', data.solvedToday, COLORS.green)}
        ${statCell('Total Solved', data.totalSolvedAcrossSheets, COLORS.text)}
        ${statCell('Remaining', data.remainingQuestions, COLORS.muted)}
      </tr>
    </table>
    <div style="margin-top:12px;font-size:12px;color:${COLORS.muted};">Overall sheet progress: <strong style="color:${COLORS.green};">${escapeHtml(data.progressPct)}%</strong></div>
    ${progressBar(data.progressPct)}
    ${recentHtml}
  `;

  return {
    subject: hasSolved
      ? `Daily Progress (${data.dateLabel}): ${data.solvedToday} solved today`
      : `Keep your streak going — ${data.remainingQuestions} questions waiting`,
    html: wrapEmailLayout({
      preheader: hasSolved
        ? `${data.solvedToday} solved today — ${data.progressPct}% overall progress.`
        : `Gentle reminder: ${data.remainingQuestions} questions remaining.`,
      heading: hasSolved ? `Great work today, ${safeName}!` : `Gentle reminder, ${safeName}`,
      bodyHtml,
      ctaLabel: hasSolved ? 'Continue Solving' : 'Open Debuggerzz',
      ctaUrl: sheetsUrl,
      links: data.links,
    }),
    text: [
      `Hi ${safeName} (${data.dateLabel}),`,
      '',
      motivation,
      `Solved today: ${data.solvedToday}`,
      `Total solved across enrolled sheets: ${data.totalSolvedAcrossSheets}`,
      `Remaining questions: ${data.remainingQuestions}`,
      `Progress: ${data.progressPct}%`,
      '',
      `Open Coding Sheets: ${sheetsUrl}`,
      `Manage preferences: ${data.links.managePreferencesUrl}`,
      `Unsubscribe: ${data.links.unsubscribeUrl}`,
    ].join('\n'),
  };
}

export function buildWeeklySummaryEmail(data: WeeklySummaryEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const leaderboardUrl = `${data.siteUrl}/leaderboard`;
  const dashboardUrl = `${data.siteUrl}/dashboard`;
  const maxDayCount = Math.max(1, ...data.dailyActivity.map((d) => d.count));

  const activityBarsHtml = data.dailyActivity
    .map((day) => {
      const pct = day.count > 0 ? Math.max(16, Math.round((day.count / maxDayCount) * 100)) : 5;
      const color = day.count > 0 ? COLORS.green : COLORS.barTrack;
      return `<td width="14.28%" style="vertical-align:bottom;text-align:center;padding:0 3px;">
        <div style="font-size:10px;color:${COLORS.text};margin-bottom:4px;font-weight:700;">${day.count}</div>
        <div style="height:52px;vertical-align:bottom;">
          <div style="width:100%;height:${pct}%;background:${color};border-radius:4px 4px 0 0;margin-top:${Math.round(((100 - pct) * 52) / 100)}px;"></div>
        </div>
        <div style="font-size:10px;color:${COLORS.subtle};margin-top:4px;">${escapeHtml(day.label)}</div>
      </td>`;
    })
    .join('');

  const rankDeltaText =
    data.currentRank != null && data.previousWeekRank != null
      ? (() => {
          const diff = data.previousWeekRank - data.currentRank;
          if (diff > 0) return `Up ${diff} from #${data.previousWeekRank}`;
          if (diff < 0) return `Down ${Math.abs(diff)} from #${data.previousWeekRank}`;
          return `Same as last week (#${data.previousWeekRank})`;
        })()
      : 'Previous week rank not recorded yet';

  const coursesHtml =
    data.courseBreakdown && data.courseBreakdown.length > 0
      ? `${sectionHeader('Course-wise Progress')}
         <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
           ${data.courseBreakdown
             .map(
               (c) => `<tr>
                 <td style="padding:7px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.text};">${escapeHtml(c.courseTitle)}</td>
                 <td style="padding:7px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.green};text-align:right;white-space:nowrap;">+${escapeHtml(c.completedThisWeek)} wk</td>
                 <td style="padding:7px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.muted};text-align:right;white-space:nowrap;">${escapeHtml(c.completedLessons)}/${escapeHtml(c.totalLessons)} (${escapeHtml(c.progressPct)}%)</td>
               </tr>`
             )
             .join('')}
         </table>`
      : '';

  const sheetRowsHtml = data.sheetBreakdown
    .map(
      (s) => `<tr>
        <td style="padding:7px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.text};">${escapeHtml(s.sheetTitle)}</td>
        <td style="padding:7px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.green};text-align:right;white-space:nowrap;">+${escapeHtml(s.solvedThisWeek)} wk</td>
        <td style="padding:7px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.muted};text-align:right;white-space:nowrap;">${escapeHtml(s.solved)}/${escapeHtml(s.total)} (${escapeHtml(s.progressPct)}%)</td>
      </tr>`
    )
    .join('');

  const badgesHtml =
    data.badgesEarnedThisWeek && data.badgesEarnedThisWeek.length > 0
      ? `${sectionHeader('Badges Earned This Week')}
         <div style="display:block;">
           ${data.badgesEarnedThisWeek
             .map(
               (b) => `<div style="background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:8px;padding:10px 12px;margin-bottom:6px;">
                 <div style="font-size:13px;font-weight:700;color:${COLORS.text};">${escapeHtml(b.name)}</div>
                 ${b.description ? `<div style="font-size:12px;color:${COLORS.muted};margin-top:2px;">${escapeHtml(b.description)}</div>` : ''}
               </div>`
             )
             .join('')}
         </div>`
      : '';

  const goalsHtml =
    data.nextGoals && data.nextGoals.length > 0
      ? `${sectionHeader('Suggested Next Goals')}
         <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.65;color:${COLORS.muted};">
           ${data.nextGoals.map((g) => `<li>${escapeHtml(g)}</li>`).join('')}
         </ul>`
      : '';

  const externalHtml =
    data.externalPlatforms.length > 0
      ? `${sectionHeader('External Coding Platforms (Tracked Separately)')}
         <p style="margin:0 0 8px 0;font-size:11px;color:${COLORS.subtle};">Counts below are kept separate from Smart Learn sheet totals to avoid double-counting overlapping problems.</p>
         <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
           ${data.externalPlatforms
             .map(
               (p) => `<tr>
                 <td style="padding:6px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.text};"><strong>${escapeHtml(p.platform)}</strong> <span style="color:${COLORS.subtle};">@${escapeHtml(p.handle)}</span></td>
                 <td style="padding:6px 4px;border-bottom:1px solid ${COLORS.border};font-size:12px;color:${COLORS.muted};text-align:right;">
                   ${p.totalSolved !== null ? `${escapeHtml(p.totalSolved)} solved` : 'N/A'}
                   ${p.rating !== null ? ` · Rating ${escapeHtml(p.rating)}` : ''}
                   ${p.contestsTotal !== null ? ` · ${escapeHtml(p.contestsTotal)} contests` : ''}
                 </td>
               </tr>`
             )
             .join('')}
         </table>`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:13px;color:${COLORS.subtle};">Week of ${escapeHtml(data.weekLabel)} · ${escapeHtml(data.totalEnrolledSheets)} enrolled sheet(s)</p>
    ${
      data.bestAchievement
        ? `<div style="background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:8px;padding:11px 12px;margin-bottom:12px;font-size:13px;color:${COLORS.text};">
             <strong style="color:${COLORS.green};">Best achievement:</strong> ${escapeHtml(data.bestAchievement)}
           </div>`
        : ''
    }
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:8px 0;table-layout:fixed;">
      <tr>
        ${statCell('Solved (Week)', data.totalSolvedThisWeek, COLORS.green)}
        ${statCell('Attempted (Week)', data.totalAttemptedThisWeek ?? data.totalSolvedThisWeek, COLORS.text)}
        ${statCell('XP (Week)', data.weeklyXpEarned != null ? `+${data.weeklyXpEarned}` : '0', COLORS.green)}
      </tr>
    </table>
    <div style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;margin-top:10px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:${COLORS.subtle};margin-bottom:8px;">
        Leaderboard Snapshot
      </div>
      <div style="font-size:13px;color:${COLORS.text};line-height:1.6;">
        Rank: <strong>${data.currentRank != null ? `#${escapeHtml(data.currentRank)}` : 'Unranked'}</strong>
        · Lifetime XP: <strong>${escapeHtml(data.lifetimeXp ?? 0)}</strong>
        <br/><span style="font-size:12px;color:${COLORS.subtle};">${escapeHtml(rankDeltaText)}</span>
        <br/><a href="${escapeHtml(leaderboardUrl)}" style="font-size:12px;font-weight:700;color:${COLORS.green};text-decoration:none;">Open Leaderboard &rarr;</a>
      </div>
    </div>
    <div style="margin-top:12px;background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:${COLORS.subtle};margin-bottom:8px;">
        Daily Activity ${data.bestDayLabel && data.bestDayCount > 0 ? `· Best: ${escapeHtml(data.bestDayLabel)} (${escapeHtml(data.bestDayCount)})` : ''}
      </div>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        <tr>${activityBarsHtml}</tr>
      </table>
    </div>
    ${coursesHtml}
    ${sheetRowsHtml ? `${sectionHeader('Sheet-wise Progress')}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${sheetRowsHtml}</table>` : ''}
    ${badgesHtml}
    ${goalsHtml}
    ${externalHtml}
  `;

  return {
    subject: `Weekly Learning Wrap-Up (${data.weekLabel}): ${data.totalSolvedThisWeek} solved`,
    html: wrapEmailLayout({
      preheader: `${data.totalSolvedThisWeek} solved · ${data.weeklyXpEarned != null ? `+${data.weeklyXpEarned} XP` : 'Weekly summary'} · ${data.overallCompletionPct}% sheet completion.`,
      heading: `Weekly Learning Wrap-Up, ${safeName}`,
      bodyHtml,
      ctaLabel: 'Open Debuggerzz',
      ctaUrl: dashboardUrl,
      links: data.links,
      siteUrl: data.siteUrl,
      headerBadge: 'Daily Report',
    }),
    text: [
      `Weekly Learning Wrap-Up (${data.weekLabel}) — Hi ${safeName},`,
      '',
      data.bestAchievement ? `Best achievement: ${data.bestAchievement}` : '',
      `Questions solved this week: ${data.totalSolvedThisWeek}`,
      `Problems attempted this week: ${data.totalAttemptedThisWeek ?? data.totalSolvedThisWeek}`,
      `Weekly XP earned: ${data.weeklyXpEarned ?? 0}`,
      `Lifetime XP: ${data.lifetimeXp ?? 0}`,
      `Leaderboard rank: ${data.currentRank != null ? `#${data.currentRank}` : 'Unranked'} (${rankDeltaText})`,
      `Overall sheet completion: ${data.totalSolvedAcrossSheets}/${data.totalQuestionsAcrossSheets} (${data.overallCompletionPct}%)`,
      data.badgesEarnedThisWeek?.length
        ? `Badges earned: ${data.badgesEarnedThisWeek.map((b) => b.name).join(', ')}`
        : '',
      '',
      `Open Leaderboard: ${leaderboardUrl}`,
      `Open Debuggerzz: ${dashboardUrl}`,
      `Manage preferences: ${data.links.managePreferencesUrl}`,
      `Unsubscribe: ${data.links.unsubscribeUrl}`,
    ].filter(Boolean).join('\n'),
  };
}

export function buildCodingBattleEmail(data: CodingBattleEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const paragraphs = String(data.bodyText || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const bodyParagraphsHtml = paragraphs.length
    ? paragraphs
        .map(
          (p) =>
            `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`
        )
        .join('')
    : '';

  const hasBattleMeta = Boolean(
    data.battleTitle || data.battleStartIstLabel || data.durationMinutes || data.joinCode
  );

  const battleCardHtml = hasBattleMeta
    ? `<div style="background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:10px;padding:15px;margin:14px 0;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.05em;color:${COLORS.green};font-weight:700;">Coding Battle Details</div>
        ${data.battleTitle ? `<div style="font-size:16px;font-weight:700;color:${COLORS.text};margin-top:4px;">${escapeHtml(data.battleTitle)}</div>` : ''}
        <div style="font-size:13px;color:${COLORS.muted};margin-top:6px;line-height:1.6;">
          ${data.battleStartIstLabel ? `Start: <strong style="color:${COLORS.text};">${escapeHtml(data.battleStartIstLabel)}</strong><br/>` : ''}
          ${data.durationMinutes ? `Duration: <strong style="color:${COLORS.text};">${escapeHtml(data.durationMinutes)} min</strong><br/>` : ''}
          ${data.joinCode ? `Join Code: <span style="display:inline-block;background:${COLORS.headerBg};color:${COLORS.greenBright};font-family:monospace;font-weight:700;padding:2px 8px;border-radius:5px;letter-spacing:0.06em;">${escapeHtml(data.joinCode)}</span>` : ''}
        </div>
      </div>`
    : '';

  const bodyHtml = `
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">
      Hi <strong style="color:${COLORS.text};">${escapeHtml(safeName)}</strong>,
    </p>
    ${battleCardHtml}
    ${bodyParagraphsHtml}
  `;

  const textLines = [
    `Hi ${safeName},`,
    '',
    data.battleTitle ? `Battle: ${data.battleTitle}` : '',
    data.battleStartIstLabel ? `Start: ${data.battleStartIstLabel}` : '',
    data.durationMinutes ? `Duration: ${data.durationMinutes} min` : '',
    data.joinCode ? `Join Code: ${data.joinCode}` : '',
    '',
    ...paragraphs,
    '',
    `${data.ctaLabel}: ${data.ctaUrl}`,
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`,
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));

  return {
    subject: data.subject.trim() || 'Coding Battle Update — Debuggerzz',
    html: wrapEmailLayout({
      preheader: data.battleTitle ? `${data.battleTitle} — ${data.subject}` : data.subject,
      heading: data.heading.trim() || data.subject.trim() || 'Coding Battle Announcement',
      bodyHtml,
      ctaLabel: data.ctaLabel.trim() || 'Open Code Arena',
      ctaUrl: data.ctaUrl,
      links: data.links,
      siteUrl: data.siteUrl,
      headerBadge: 'Coding Battle',
    }),
    text: textLines.join('\n'),
  };
}

export function buildCustomCampaignEmail(data: CustomCampaignEmailData): RenderedEmail {
  const safeName = data.recipientName || 'Student';
  const safeBodyHtml = sanitizeEmailHtml(data.bodyHtml);
  const canonicalUrl = (data.siteUrl || 'https://institute-ashen.vercel.app').replace(/\/+$/, '');
  const topicBadge = data.topic
    ? `<div style="display:inline-block;margin-bottom:10px;padding:3px 9px;border-radius:999px;background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};color:${COLORS.green};font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(data.topic)}</div>`
    : '';

  const bodyHtml = `
    ${topicBadge}
    <p style="margin:0 0 12px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">
      Hi <strong style="color:${COLORS.text};">${escapeHtml(safeName)}</strong>,
    </p>
    <div style="font-size:14px;line-height:1.65;color:${COLORS.muted};">${safeBodyHtml}</div>
  `;

  const plainBody = stripHtmlToText(safeBodyHtml);
  return {
    subject: data.subject.trim() || 'Update from Debuggerzz',
    html: wrapEmailLayout({
      preheader: plainBody.slice(0, 120) || data.subject,
      heading: data.heading.trim() || data.subject.trim() || 'Debuggerzz Update',
      bodyHtml,
      ctaLabel: data.ctaLabel.trim() || 'Open Debuggerzz',
      ctaUrl: data.ctaUrl,
      links: data.links,
      siteUrl: canonicalUrl,
      headerBadge: data.topic || 'Announcement',
    }),
    text: [
      `Hi ${safeName},`,
      '',
      plainBody,
      '',
      `${data.ctaLabel || 'Open Debuggerzz'}: ${data.ctaUrl}`,
      `Open App: ${canonicalUrl}`,
      `Manage preferences: ${data.links.managePreferencesUrl}`,
      `Unsubscribe: ${data.links.unsubscribeUrl}`,
    ].join('\n'),
  };
}

export interface NewYear2027FlyerEmailData {
  firstName: string;
  heroImageUrl?: string;
  siteUrl: string;
  links: EmailFooterLinks;
}

export function buildNewYear2027FlyerEmail(data: NewYear2027FlyerEmailData): RenderedEmail {
  const safeFirstName = (data.firstName || '').trim().split(/\s+/)[0] || 'Coder';
  const rawSiteUrl = (data.siteUrl || 'https://institute-ashen.vercel.app').replace(/\/+$/, '');
  const canonicalUrl = rawSiteUrl.startsWith('https://') ? rawSiteUrl : 'https://institute-ashen.vercel.app';
  const footerHost = resolveCanonicalFooterHost(canonicalUrl);
  const logoUrl = `${canonicalUrl}/images/debuggerzz-logo-email.png`;
  const heroUrl = data.heroImageUrl || `${canonicalUrl}/images/ny2027-hero.gif`;
  const beginnerUrl = `${canonicalUrl}/share/sheet/beginner-coder`;
  const freshersUrl = `${canonicalUrl}/share/sheet/dsa-company-roadmap-520`;
  const subject = 'Wishing you a Happy New Year 2027 from Debuggerzz';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>Happy New Year 2027 — Debuggerzz</title>
  <style>
    @media (prefers-reduced-motion: no-preference) {
      @keyframes nyGlow {
        0%, 100% { box-shadow: 0 0 12px rgba(34, 197, 94, 0.28); }
        50% { box-shadow: 0 0 24px rgba(34, 197, 94, 0.55); }
      }
      @keyframes nySparkle {
        0%, 100% { opacity: 0.72; }
        50% { opacity: 1; }
      }
      .ny-cta-glow { animation: nyGlow 3s ease-in-out infinite; }
      .ny-sparkle { animation: nySparkle 2.4s ease-in-out infinite; }
    }
    @media only screen and (max-width: 600px) {
      .ny-outer { padding: 8px 4px !important; }
      .ny-header { padding: 12px 14px !important; }
      .ny-pad { padding: 18px 14px !important; }
      .ny-col { display: block !important; width: 100% !important; padding: 0 0 10px 0 !important; box-sizing: border-box !important; }
      .ny-feat-col { display: block !important; width: 100% !important; padding: 0 0 6px 0 !important; box-sizing: border-box !important; }
      .ny-cta-btn { display: block !important; width: auto !important; text-align: center !important; margin: 0 0 10px 0 !important; }
      .ny-year { font-size: 38px !important; }
      .ny-logo-img { width: 30px !important; height: 30px !important; }
      .ny-open-btn { padding: 6px 9px !important; font-size: 11px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#050505;color:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">Happy New Year 2027, ${escapeHtml(safeFirstName)}! Start your DSA journey on Debuggerzz with Beginner Coder and DSA for Freshers.</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="ny-outer" style="background:#050505;padding:18px 8px;width:100%;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#090c0a;border:1px solid #263d2d;border-top:2px solid #d4af37;border-radius:14px;overflow:hidden;table-layout:fixed;">
          <tr>
            <td class="ny-header" style="padding:14px 20px;background:#050505;border-bottom:1px solid #1a2820;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;min-width:0;">
                    <a href="${escapeHtml(canonicalUrl)}" style="text-decoration:none;display:inline-block;">
                      <table role="presentation" cellspacing="0" cellpadding="0">
                        <tr>
                          <td style="vertical-align:middle;padding-right:9px;">
                            <img src="${escapeHtml(logoUrl)}" alt="Debuggerzz" width="34" height="34" class="ny-logo-img" style="display:block;width:34px;height:34px;border-radius:50%;background:#ffffff;border:1.5px solid #d4af37;object-fit:cover;" />
                          </td>
                          <td style="vertical-align:middle;">
                            <div style="color:#22c55e;font-weight:800;font-size:14px;letter-spacing:0.08em;line-height:1.15;">DEBUGGERZZ</div>
                            <div style="color:#d4af37;font-size:10px;letter-spacing:0.12em;text-transform:uppercase;margin-top:2px;">New Year 2027 Edition</div>
                          </td>
                        </tr>
                      </table>
                    </a>
                  </td>
                  <td align="right" style="vertical-align:middle;white-space:nowrap;padding-left:8px;">
                    <a href="${escapeHtml(canonicalUrl)}" class="ny-open-btn" style="display:inline-block;background:#22c55e;color:#050505;font-weight:800;font-size:11.5px;text-decoration:none;padding:7px 12px;border-radius:6px;">Open App &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0;background:#050505;text-align:center;">
              <a href="${escapeHtml(canonicalUrl)}" style="display:block;text-decoration:none;">
                <img src="${escapeHtml(heroUrl)}" alt="Happy New Year 2027 — Golden fireworks and emerald glow from Debuggerzz" width="600" height="338" style="display:block;width:100%;max-width:600px;height:auto;border:0;background:#050505;color:#fde68a;font-size:28px;font-weight:800;line-height:1.4;" />
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:11px 20px;background:#070a08;text-align:center;border-bottom:1px solid #1b2d22;">
              <span class="ny-sparkle" style="font-size:11px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;color:#d4af37;">&#10022;</span>
              <span style="font-size:11.5px;letter-spacing:0.18em;text-transform:uppercase;color:#22c55e;font-weight:700;margin:0 10px;">Code &middot; Build &middot; Rise in 2027</span>
              <span class="ny-sparkle" style="font-size:11px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;color:#d4af37;">&#10022;</span>
            </td>
          </tr>
          <tr>
            <td class="ny-pad" style="padding:22px 22px 8px 22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0d1410;border:1px solid #1f3d2b;border-left:3px solid #d4af37;border-radius:10px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <div style="font-size:16px;font-weight:700;color:#f5f5f5;margin:0 0 8px 0;">Hi <span style="color:#fde68a;">${escapeHtml(safeFirstName)}</span>,</div>
                    <p style="margin:0;font-size:14px;line-height:1.65;color:#d4d4d4;">
                      May 2027 bring you new opportunities, stronger skills, exciting challenges and meaningful achievements.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="ny-pad" style="padding:18px 22px 6px 22px;">
              <div style="text-align:center;margin-bottom:14px;">
                <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#d4af37;">&#10022; Begin Today &#10022;</div>
                <div style="font-size:19px;font-weight:800;color:#f5f5f5;margin-top:4px;">Start Your DSA Journey</div>
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;">
                <tr>
                  <td width="50%" class="ny-col" style="vertical-align:top;padding-right:6px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0d1410;border:1px solid #224431;border-top:2px solid #22c55e;border-radius:10px;">
                      <tr>
                        <td style="padding:15px 14px;">
                          <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#22c55e;">01 &middot; Foundation</div>
                          <div style="font-size:15.5px;font-weight:800;color:#f5f5f5;margin-top:5px;">Beginner Coder</div>
                          <ul style="margin:8px 0 12px 0;padding-left:16px;font-size:12.5px;line-height:1.6;color:#d4d4d4;">
                            <li>Beginner-friendly problem solving</li>
                            <li>Start with programming fundamentals</li>
                            <li>Build confidence step by step</li>
                          </ul>
                          <a href="${escapeHtml(beginnerUrl)}" style="display:inline-block;background:#163022;border:1px solid #22c55e;color:#bbf7d0;font-size:12px;font-weight:700;text-decoration:none;padding:7px 11px;border-radius:6px;">Explore Beginner Coder &rarr;</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td width="50%" class="ny-col" style="vertical-align:top;padding-left:6px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#11100a;border:1px solid #4a3c11;border-top:2px solid #d4af37;border-radius:10px;">
                      <tr>
                        <td style="padding:15px 14px;">
                          <div style="font-size:10px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#f5c542;">02 &middot; Interview Prep</div>
                          <div style="font-size:15.5px;font-weight:800;color:#f5f5f5;margin-top:5px;">DSA for Freshers</div>
                          <ul style="margin:8px 0 12px 0;padding-left:16px;font-size:12.5px;line-height:1.6;color:#d4d4d4;">
                            <li>Strengthen DSA fundamentals</li>
                            <li>Practice structured questions</li>
                            <li>Prepare for technical interviews</li>
                          </ul>
                          <a href="${escapeHtml(freshersUrl)}" style="display:inline-block;background:#221c09;border:1px solid #d4af37;color:#fef08a;font-size:12px;font-weight:700;text-decoration:none;padding:7px 11px;border-radius:6px;">Explore DSA for Freshers &rarr;</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="ny-pad" style="padding:16px 22px 8px 22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0c0e0c;border:1px solid #262e28;border-radius:12px;">
                <tr>
                  <td style="padding:16px 16px 14px 16px;text-align:center;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#22c55e;">One Unified Arena</div>
                    <div style="font-size:17px;font-weight:800;color:#f5f5f5;margin-top:4px;">Multi-Platform Coding Experience</div>
                    <table role="presentation" cellspacing="0" cellpadding="0" align="center" style="margin:12px auto 10px auto;">
                      <tr>
                        <td style="padding:0 4px;">
                          <span style="display:inline-block;padding:6px 11px;border-radius:999px;background:#151209;border:1px solid #d4af37;color:#fde68a;font-size:11.5px;font-weight:800;letter-spacing:0.03em;">CC &middot; CodeChef</span>
                        </td>
                        <td style="padding:0 4px;">
                          <span style="display:inline-block;padding:6px 11px;border-radius:999px;background:#0d1a12;border:1px solid #22c55e;color:#bbf7d0;font-size:11.5px;font-weight:800;letter-spacing:0.03em;">CF &middot; Codeforces</span>
                        </td>
                        <td style="padding:0 4px;">
                          <span style="display:inline-block;padding:6px 11px;border-radius:999px;background:#151209;border:1px solid #d4af37;color:#fde68a;font-size:11.5px;font-weight:800;letter-spacing:0.03em;">LC &middot; LeetCode</span>
                        </td>
                      </tr>
                    </table>
                    <p style="margin:0 0 14px 0;font-size:13px;line-height:1.6;color:#d4d4d4;">
                      One platform to organize your coding journey. Discover curated problems without wasting time searching across multiple websites.
                    </p>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="text-align:left;table-layout:fixed;">
                      <tr>
                        <td width="50%" class="ny-feat-col" style="padding:0 6px 6px 0;vertical-align:top;">
                          <div style="background:#111613;border:1px solid #1e3326;border-radius:6px;padding:7px 10px;font-size:12px;color:#e5e5e5;"><span style="color:#d4af37;font-weight:800;">&#9670;</span> &nbsp;Company-wise tags</div>
                        </td>
                        <td width="50%" class="ny-feat-col" style="padding:0 0 6px 6px;vertical-align:top;">
                          <div style="background:#111613;border:1px solid #1e3326;border-radius:6px;padding:7px 10px;font-size:12px;color:#e5e5e5;"><span style="color:#22c55e;font-weight:800;">&#9670;</span> &nbsp;Topic-wise categorization</div>
                        </td>
                      </tr>
                      <tr>
                        <td width="50%" class="ny-feat-col" style="padding:0 6px 6px 0;vertical-align:top;">
                          <div style="background:#111613;border:1px solid #1e3326;border-radius:6px;padding:7px 10px;font-size:12px;color:#e5e5e5;"><span style="color:#22c55e;font-weight:800;">&#9670;</span> &nbsp;Difficulty levels</div>
                        </td>
                        <td width="50%" class="ny-feat-col" style="padding:0 0 6px 6px;vertical-align:top;">
                          <div style="background:#111613;border:1px solid #1e3326;border-radius:6px;padding:7px 10px;font-size:12px;color:#e5e5e5;"><span style="color:#d4af37;font-weight:800;">&#9670;</span> &nbsp;Structured problem sheets</div>
                        </td>
                      </tr>
                      <tr>
                        <td width="50%" class="ny-feat-col" style="padding:0 6px 0 0;vertical-align:top;">
                          <div style="background:#111613;border:1px solid #1e3326;border-radius:6px;padding:7px 10px;font-size:12px;color:#e5e5e5;"><span style="color:#d4af37;font-weight:800;">&#9670;</span> &nbsp;Progress tracking</div>
                        </td>
                        <td width="50%" class="ny-feat-col" style="padding:0 0 0 6px;vertical-align:top;">
                          <div style="background:#111613;border:1px solid #1e3326;border-radius:6px;padding:7px 10px;font-size:12px;color:#e5e5e5;"><span style="color:#22c55e;font-weight:800;">&#9670;</span> &nbsp;Sheet leaderboards</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="ny-pad" style="padding:18px 22px 10px 22px;text-align:center;">
              <a href="${escapeHtml(canonicalUrl)}" class="ny-cta-btn ny-cta-glow" style="display:inline-block;background:#22c55e;color:#050505;font-weight:900;font-size:13.5px;letter-spacing:0.05em;text-decoration:none;padding:13px 22px;border-radius:8px;margin:0 5px 8px 5px;">START YOUR DSA JOURNEY &rarr;</a>
              <a href="${escapeHtml(canonicalUrl)}" class="ny-cta-btn" style="display:inline-block;background:#0b0d0c;border:1.5px solid #d4af37;color:#fde68a;font-weight:800;font-size:13px;letter-spacing:0.05em;text-decoration:none;padding:12px 20px;border-radius:8px;margin:0 5px 8px 5px;">JOIN DEBUGGERZZ NOW &rarr;</a>
            </td>
          </tr>
          <tr>
            <td class="ny-pad" style="padding:12px 22px 24px 22px;text-align:center;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #2b2410;padding-top:18px;">
                <tr>
                  <td style="padding-top:16px;">
                    <div class="ny-sparkle" style="color:#d4af37;font-size:13px;letter-spacing:0.3em;margin-bottom:8px;">&#10022; &#10023; &#10022;</div>
                    <div style="font-size:16px;font-weight:800;color:#fde68a;letter-spacing:0.02em;">New year. New goals. New possibilities.</div>
                    <p style="margin:8px auto 14px auto;max-width:440px;font-size:13px;line-height:1.6;color:#d4d4d4;">
                      Start with one problem. Stay consistent. Keep learning. Make 2027 count!
                    </p>
                    <div style="font-size:13px;color:#a3a3a3;line-height:1.6;">
                      Warm wishes,<br/>
                      <strong style="color:#22c55e;font-size:14px;">Team Debuggerzz</strong>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 20px;background:#050505;border-top:1px solid #1a2820;color:#8a8a8a;font-size:11.5px;line-height:1.6;text-align:center;">
              <p style="margin:0 0 6px 0;color:#a3a3a3;font-weight:600;">
                Debuggerzz &middot; <a href="${escapeHtml(canonicalUrl)}" style="color:#22c55e;text-decoration:none;">${escapeHtml(footerHost)}</a>
              </p>
              <p style="margin:0 0 8px 0;">You received this email because of your Debuggerzz account.</p>
              <a href="${escapeHtml(data.links.managePreferencesUrl)}" style="color:#22c55e;font-weight:600;text-decoration:none;margin-right:14px;">Manage email preferences</a>
              <a href="${escapeHtml(data.links.unsubscribeUrl)}" style="color:#a3a3a3;text-decoration:underline;">Unsubscribe</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `HAPPY NEW YEAR 2027 — DEBUGGERZZ`,
    '',
    `Hi ${safeFirstName},`,
    '',
    'May 2027 bring you new opportunities, stronger skills, exciting challenges and meaningful achievements.',
    '',
    'START YOUR DSA JOURNEY:',
    `1. Beginner Coder — Beginner-friendly problem solving, start with fundamentals, build confidence step by step.`,
    `   Explore Beginner Coder: ${beginnerUrl}`,
    `2. DSA for Freshers — Strengthen DSA fundamentals, practice structured questions, prepare for technical interviews.`,
    `   Explore DSA for Freshers: ${freshersUrl}`,
    '',
    'MULTI-PLATFORM CODING EXPERIENCE:',
    'CodeChef (CC) · Codeforces (CF) · LeetCode (LC)',
    'One platform to organize your coding journey. Discover curated problems without wasting time searching across multiple websites.',
    '- Company-wise tags',
    '- Topic-wise categorization',
    '- Difficulty levels',
    '- Structured problem sheets',
    '- Progress tracking',
    '- Sheet leaderboards',
    '',
    `START YOUR DSA JOURNEY: ${canonicalUrl}`,
    `JOIN DEBUGGERZZ NOW: ${canonicalUrl}`,
    '',
    'New year. New goals. New possibilities.',
    'Start with one problem. Stay consistent. Keep learning. Make 2027 count!',
    '',
    'Warm wishes,',
    'Team Debuggerzz',
    '',
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function buildBattleLifecycleEmail(data: BattleLifecycleEmailData): RenderedEmail {
  const safeName = data.studentName || 'Student';
  const cleanSiteUrl = data.siteUrl.replace(/\/+$/, '');
  const arenaUrl = `${cleanSiteUrl}/code-arena`;

  let subject = `Coding Battle: ${data.battleTitle}`;
  let heading = data.battleTitle;
  let bodyText = '';
  let ctaLabel = 'Open Code Arena';

  switch (data.eventType) {
    case 'battle_invitation':
      subject = `You're invited: ${data.battleTitle}`;
      heading = `Battle Invitation: ${data.battleTitle}`;
      bodyText = `You are invited to compete in "${data.battleTitle}" on Debuggerzz Code Arena. Enter the join code below to reserve your spot.`;
      ctaLabel = 'Join Battle Lobby';
      break;
    case 'battle_reminder':
      subject = `Reminder: ${data.battleTitle} starts soon`;
      heading = `Upcoming Battle: ${data.battleTitle}`;
      bodyText = `Friendly reminder that "${data.battleTitle}" is coming up soon. Keep your environment ready and log in a few minutes early.`;
      ctaLabel = 'Enter Battle Lobby';
      break;
    case 'battle_registration':
      subject = `Registered for ${data.battleTitle}`;
      heading = `Registration confirmed!`;
      bodyText = `You are officially registered for "${data.battleTitle}". Use your join code whenever the lobby opens.`;
      ctaLabel = 'View Battle Lobby';
      break;
    case 'battle_start':
      subject = `LIVE NOW: ${data.battleTitle}`;
      heading = `${data.battleTitle} is live now!`;
      bodyText = `The coding battle has started! Open Code Arena right away to solve problems and climb the leaderboard.`;
      ctaLabel = 'Compete Now';
      break;
    case 'battle_result':
      subject = `Results posted: ${data.battleTitle}`;
      heading = `Final Results — ${data.battleTitle}`;
      bodyText = `Thank you for competing in "${data.battleTitle}"!${
        data.rank != null ? ` Your final rank: #${data.rank}.` : ''
      }${data.solvedCount != null ? ` Problems solved: ${data.solvedCount}.` : ''}${
        data.score != null ? ` Final score: ${data.score} pts.` : ''
      }`;
      ctaLabel = 'View Results';
      break;
    case 'battle_winner':
      subject = `Congratulations! Winner in ${data.battleTitle}`;
      heading = `You finished #1 in ${data.battleTitle}!`;
      bodyText = `Huge congratulations on winning "${data.battleTitle}"!${
        data.solvedCount != null ? ` Problems solved: ${data.solvedCount}.` : ''
      }${data.score != null ? ` Final score: ${data.score} pts.` : ''} Open Code Arena to view your leaderboard standing and certificate eligibility.`;
      ctaLabel = 'View Victory Board';
      break;
  }

  return buildCodingBattleEmail({
    studentName: safeName,
    subject,
    heading,
    bodyText,
    battleTitle: data.battleTitle,
    battleStartIstLabel: data.battleStartIstLabel,
    durationMinutes: data.durationMinutes,
    joinCode: data.joinCode,
    ctaLabel,
    ctaUrl: arenaUrl,
    siteUrl: cleanSiteUrl,
    links: data.links,
  });
}
