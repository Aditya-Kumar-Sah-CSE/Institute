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
  totalQuestions: number;
  solvedQuestions: number;
  remainingQuestions: number;
  progressPct: number;
  recentSolved: string[];
}

export interface WeeklyContestCardItem {
  title: string;
  platform: string;
  startTimeIstLabel: string;
  registerUrl: string;
  registrationStatus: string;
  deadlineLabel?: string | null;
}

export interface DailyStudentReportEmailData {
  studentName: string;
  dateLabel: string;
  activitySummary: string;
  courses: DailyCourseProgressItem[];
  sheets: DailySheetProgressItem[];
  contests: WeeklyContestCardItem[];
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
  const dashboardUrl = `${data.siteUrl}/dashboard`;
  const hasSolved = data.solvedToday > 0;
  const hasCourses = data.courses.length > 0;
  const hasSheets = data.sheets.length > 0;

  const subject = hasSolved
    ? `Daily Learning Report (${data.dateLabel}): ${data.solvedToday} solved today`
    : `Daily Learning Report (${data.dateLabel}): Your plan on Debuggerzz`;

  const motivation = hasSolved
    ? `You solved ${data.solvedToday} coding sheet question${data.solvedToday === 1 ? '' : 's'} today — keep building that consistency one step at a time.`
    : hasCourses || hasSheets
      ? 'No sheet solves logged yet for this day. Even one focused lesson or problem keeps your learning rhythm alive.'
      : 'Welcome to Debuggerzz! Enroll in a course or coding sheet to start tracking your daily progress here.';

  const coursesHtml = hasCourses
    ? `${sectionHeader('My Courses')}
       ${data.courses
         .map(
           (c) => `<div style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;margin-bottom:8px;">
             <div style="font-size:14px;font-weight:700;color:${COLORS.text};">${escapeHtml(c.courseTitle)}</div>
             <div style="font-size:12px;color:${COLORS.muted};margin-top:4px;">
               <strong>${escapeHtml(c.progressPct)}%</strong> complete · ${escapeHtml(c.completedLessons)}/${escapeHtml(c.totalLessons)} lessons · ${escapeHtml(c.pendingLessons)} pending
               ${c.latestActivityLabel ? `<br/>Latest activity: ${escapeHtml(c.latestActivityLabel)}` : ''}
             </div>
             ${progressBar(c.progressPct)}
             <div style="margin-top:9px;">
               <a href="${escapeHtml(c.courseUrl)}" style="display:inline-block;font-size:12px;font-weight:700;color:${COLORS.green};text-decoration:none;border:1px solid ${COLORS.greenBorder};background:${COLORS.greenSoft};padding:5px 10px;border-radius:6px;">Continue Learning &rarr;</a>
             </div>
           </div>`
         )
         .join('')}`
    : '';

  const sheetsHtml = hasSheets
    ? `${sectionHeader('My Coding Sheets')}
       ${data.sheets
         .map(
           (s) => `<div style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;margin-bottom:8px;">
             <div style="font-size:14px;font-weight:700;color:${COLORS.text};">${escapeHtml(s.sheetTitle)}</div>
             <div style="font-size:12px;color:${COLORS.muted};margin-top:4px;">
               <strong>${escapeHtml(s.progressPct)}%</strong> complete · ${escapeHtml(s.solvedQuestions)}/${escapeHtml(s.totalQuestions)} solved · ${escapeHtml(s.remainingQuestions)} remaining
             </div>
             ${progressBar(s.progressPct)}
             ${
               s.recentSolved.length > 0
                 ? `<div style="font-size:11px;color:${COLORS.subtle};margin-top:6px;">Recent: ${s.recentSolved.slice(0, 3).map((t) => escapeHtml(t)).join(', ')}</div>`
                 : ''
             }
             <div style="margin-top:9px;">
               <a href="${escapeHtml(s.sheetUrl)}" style="display:inline-block;font-size:12px;font-weight:700;color:${COLORS.green};text-decoration:none;border:1px solid ${COLORS.greenBorder};background:${COLORS.greenSoft};padding:5px 10px;border-radius:6px;">Continue Sheet &rarr;</a>
             </div>
           </div>`
         )
         .join('')}`
    : '';

  const contestsHtml =
    data.contests.length > 0
      ? `${sectionHeader('This Week Contests')}
         ${data.contests
           .map(
             (ct) => `<div style="background:${COLORS.surface};border:1px solid ${COLORS.border};border-radius:8px;padding:12px;margin-bottom:8px;">
               <div style="font-size:13px;font-weight:700;color:${COLORS.text};">${escapeHtml(ct.title)} <span style="font-size:11px;font-weight:600;color:${COLORS.subtle};">· ${escapeHtml(ct.platform)}</span></div>
               <div style="font-size:12px;color:${COLORS.muted};margin-top:4px;">
                 Start: ${escapeHtml(ct.startTimeIstLabel)} · Status: ${escapeHtml(ct.registrationStatus)}
                 ${ct.deadlineLabel ? ` · Deadline: ${escapeHtml(ct.deadlineLabel)}` : ''}
               </div>
               <div style="margin-top:8px;">
                 <a href="${escapeHtml(ct.registerUrl)}" style="display:inline-block;font-size:12px;font-weight:700;color:#ffffff;text-decoration:none;background:${COLORS.headerBg};padding:5px 10px;border-radius:6px;margin-right:8px;">Register Now</a>
                 <a href="${escapeHtml(`${data.siteUrl}/code-arena`)}" style="display:inline-block;font-size:12px;font-weight:700;color:${COLORS.green};text-decoration:none;">Open Contest Page &rarr;</a>
               </div>
             </div>`
           )
           .join('')}`
      : '';

  const bodyHtml = `
    <p style="margin:0 0 8px 0;font-size:14px;line-height:1.6;color:${COLORS.muted};">
      Good morning <strong style="color:${COLORS.text};">${escapeHtml(safeName)}</strong> (${escapeHtml(data.dateLabel)}). ${escapeHtml(data.activitySummary)}
    </p>
    ${
      hasSheets
        ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:10px 0;table-layout:fixed;">
             <tr>
               ${statCell('Solved Today', data.solvedToday, COLORS.green)}
               ${statCell('Sheet Solved', data.totalSolvedAcrossSheets, COLORS.text)}
               ${statCell('Remaining', data.remainingAcrossSheets, COLORS.muted)}
             </tr>
           </table>`
        : ''
    }
    ${coursesHtml}
    ${sheetsHtml}
    ${contestsHtml}
    <div style="margin-top:18px;background:${COLORS.greenSoft};border:1px solid ${COLORS.greenBorder};border-radius:8px;padding:12px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:${COLORS.green};margin-bottom:4px;">Daily Motivation</div>
      <div style="font-size:13px;line-height:1.5;color:${COLORS.text};">${escapeHtml(motivation)}</div>
    </div>
  `;

  const textLines = [
    `Good morning ${safeName} (${data.dateLabel})`,
    data.activitySummary,
    '',
  ];
  if (hasCourses) {
    textLines.push('MY COURSES:');
    data.courses.forEach((c) => {
      textLines.push(`- ${c.courseTitle}: ${c.completedLessons}/${c.totalLessons} (${c.progressPct}%, ${c.pendingLessons} pending) -> ${c.courseUrl}`);
    });
    textLines.push('');
  }
  if (hasSheets) {
    textLines.push('MY CODING SHEETS:');
    data.sheets.forEach((s) => {
      textLines.push(`- ${s.sheetTitle}: ${s.solvedQuestions}/${s.totalQuestions} (${s.progressPct}%, ${s.remainingQuestions} remaining) -> ${s.sheetUrl}`);
    });
    textLines.push('');
  }
  if (data.contests.length > 0) {
    textLines.push('THIS WEEK CONTESTS:');
    data.contests.forEach((ct) => {
      textLines.push(`- ${ct.title} (${ct.platform}) · ${ct.startTimeIstLabel} · ${ct.registerUrl}`);
    });
    textLines.push('');
  }
  textLines.push(
    motivation,
    '',
    `Open Debuggerzz: ${dashboardUrl}`,
    `Manage preferences: ${data.links.managePreferencesUrl}`,
    `Unsubscribe: ${data.links.unsubscribeUrl}`
  );

  return {
    subject,
    html: wrapEmailLayout({
      preheader: data.activitySummary,
      heading: `Good morning, ${safeName}`,
      bodyHtml,
      ctaLabel: 'Open Debuggerzz',
      ctaUrl: dashboardUrl,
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
