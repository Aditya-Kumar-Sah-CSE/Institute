import {
  formatIstDateTime,
  getLocalDateKey,
  getRolling24HourWindow,
  getWeeklyIstWindow,
  isSafeExternalUrl,
} from './config';
import type {
  DailySheetProgressItem,
  DailyStudentReportEmailData,
  EmailFooterLinks,
  ExternalPlatformWeeklySummary,
  WeeklyBadgeItem,
  WeeklyCourseProgressItem,
  WeeklySheetProgressItem,
} from './templates';

interface SheetRow {
  id: string;
  title: string;
  slug: string | null;
  sheet_type: string | null;
}

export interface StudentDailyDigestStats {
  solvedToday: number;
  totalSolvedAcrossSheets: number;
  totalQuestionsAcrossSheets: number;
  remainingQuestions: number;
  progressPct: number;
  recentCompleted: Array<{ title: string; sheetTitle: string }>;
  enrolledSheetsCount: number;
}

export interface StudentWeeklyDigestStats {
  weekStartDateKey: string;
  weekLabel: string;
  totalSolvedThisWeek: number;
  totalAttemptedThisWeek: number;
  totalEnrolledSheets: number;
  totalSolvedAcrossSheets: number;
  totalQuestionsAcrossSheets: number;
  overallCompletionPct: number;
  dailyActivity: Array<{ label: string; count: number }>;
  bestDayLabel: string | null;
  bestDayCount: number;
  sheetBreakdown: WeeklySheetProgressItem[];
  courseBreakdown: WeeklyCourseProgressItem[];
  coursesProgressedCount: number;
  coursesCompletedCount: number;
  sheetsProgressedCount: number;
  sheetsCompletedCount: number;
  badgesEarnedThisWeek: WeeklyBadgeItem[];
  weeklyXpEarned: number;
  lifetimeXp: number;
  currentRank: number | null;
  previousWeekRank: number | null;
  bestAchievement: string | null;
  nextGoals: string[];
  externalPlatforms: ExternalPlatformWeeklySummary[];
  contestsParticipated: number;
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

/**
 * Filter raw contest objects strictly to contests scheduled on `now`'s calendar date
 * in Asia/Kolkata (excludes yesterday, past weeks, tomorrow, and future dates).
 */
export function filterContestsForTodayIst(
  rawList: any[],
  now: Date = new Date()
): WeeklyContestCardItem[] {
  const todayKey = getLocalDateKey(now, 'Asia/Kolkata');
  const nowMs = now.getTime();

  return rawList
    .filter((c: any) => {
      const startTime = Number(c?.startTime);
      const endTime = Number(c?.endTime);
      if (
        typeof c?.title !== 'string' ||
        c.title.trim().length === 0 ||
        typeof c?.platform !== 'string' ||
        !Number.isFinite(startTime) ||
        !Number.isFinite(endTime) ||
        !isSafeExternalUrl(c?.registerUrl, { verifiedContestHostOnly: true })
      ) {
        return false;
      }
      const startDateKey = getLocalDateKey(new Date(startTime), 'Asia/Kolkata');
      return startDateKey === todayKey && endTime >= nowMs;
    })
    .sort((a: any, b: any) => Number(a.startTime) - Number(b.startTime))
    .slice(0, 5)
    .map((c: any) => ({
      title: String(c.title).trim(),
      platform: String(c.platform).trim(),
      startTimeIstLabel: formatIstDateTime(Number(c.startTime), 'Asia/Kolkata'),
      startTimeMs: Number(c.startTime),
      registerUrl: String(c.registerUrl).trim(),
      registrationStatus: c.status === 'LIVE' ? 'Live now' : c.status === 'STARTING_SOON' ? 'Starting soon' : 'Upcoming today',
      deadlineLabel: null,
    }));
}

/**
 * Fetch verified contests scheduled strictly TODAY in Asia/Kolkata from the app's
 * existing CDN-cached `/api/coding/contests` endpoint (called ONCE per batch).
 * Returns [] cleanly on any network error or when no contest is scheduled today.
 */
export async function fetchVerifiedTodayContests(
  siteUrl: string,
  now: Date = new Date()
): Promise<WeeklyContestCardItem[]> {
  const cleanBase = siteUrl.replace(/\/+$/, '');
  if (!cleanBase || cleanBase.startsWith('http://localhost')) {
    return [];
  }

  try {
    const res = await fetch(`${cleanBase}/api/coding/contests`, {
      signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const payload = await res.json();
    const rawList = Array.isArray(payload?.contests) ? payload.contests : [];
    return filterContestsForTodayIst(rawList, now);
  } catch {
    return [];
  }
}

function isMissingRelationError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === '42P01';
}

/**
 * Count total questions in a single coding sheet regardless of sheet_type.
 */
export async function countSheetTotalQuestions(
  adminClient: any,
  sheetId: string,
  sheetTypeRaw?: string | null
): Promise<number> {
  const sheetType = String(sheetTypeRaw || 'DSA').toUpperCase();

  if (sheetType === 'SQL') {
    const { count } = await adminClient
      .from('coding_sheet_sql_questions')
      .select('*', { count: 'exact', head: true })
      .eq('sheet_id', sheetId);
    return Number(count || 0);
  }
  if (sheetType === 'ROADMAP') {
    const { count } = await adminClient
      .from('coding_sheet_roadmap_problems')
      .select('*', { count: 'exact', head: true })
      .eq('sheet_id', sheetId);
    return Number(count || 0);
  }
  if (sheetType === 'APTITUDE') {
    const { count } = await adminClient
      .from('coding_sheet_aptitude_questions')
      .select('*', { count: 'exact', head: true })
      .eq('sheet_id', sheetId);
    return Number(count || 0);
  }
  if (sheetType === 'TCS_PREP') {
    const { count } = await adminClient
      .from('coding_sheet_tcs_questions')
      .select('*', { count: 'exact', head: true })
      .eq('sheet_id', sheetId);
    return Number(count || 0);
  }

  const { count } = await adminClient
    .from('coding_sheet_problems')
    .select('*', { count: 'exact', head: true })
    .eq('sheet_id', sheetId);
  return Number(count || 0);
}

/**
 * Count total lessons for a course using real lesson rows (falling back to courses.lesson_count).
 */
export async function countCourseTotalLessons(
  adminClient: any,
  courseId: string,
  fallbackLessonCount?: number | null
): Promise<number> {
  const { count } = await adminClient
    .from('lessons')
    .select('*', { count: 'exact', head: true })
    .eq('course_id', courseId);
  return Math.max(Number(count || 0), Number(fallbackLessonCount || 0));
}

interface EnrolledSheetMeta {
  sheetId: string;
  sheetTitle: string;
  sheetSlug: string | null;
  sheetType: string;
  totalQuestions: number;
  dsaProblemIds: string[];
  dsaProblemTitles: Map<string, string>;
}

async function loadEnrolledSheetMetadata(
  adminClient: any,
  userId: string
): Promise<EnrolledSheetMeta[]> {
  const { data: enrollments } = await adminClient
    .from('coding_sheet_enrollments')
    .select('sheet_id, coding_sheets(id, title, slug, sheet_type)')
    .eq('user_id', userId);

  const sheets: SheetRow[] = [];
  for (const row of enrollments || []) {
    const sheetObj = Array.isArray(row.coding_sheets) ? row.coding_sheets[0] : row.coding_sheets;
    if (sheetObj?.id) {
      sheets.push({
        id: sheetObj.id,
        title: sheetObj.title || 'Coding Sheet',
        slug: sheetObj.slug || null,
        sheet_type: sheetObj.sheet_type || 'DSA',
      });
    }
  }

  if (sheets.length === 0) return [];

  const metaList: EnrolledSheetMeta[] = await Promise.all(
    sheets.map(async (sheet) => {
      const sheetType = String(sheet.sheet_type || 'DSA').toUpperCase();
      if (sheetType === 'DSA' || sheetType === 'CODE' || sheetType === 'CODING') {
        const { data: links } = await adminClient
          .from('coding_sheet_problems')
          .select('problem_id, coding_problems(id, title)')
          .eq('sheet_id', sheet.id);

        const seenPids = new Set<string>();
        const dsaProblemIds: string[] = [];
        const dsaProblemTitles = new Map<string, string>();
        for (const item of links || []) {
          const prob = Array.isArray(item.coding_problems)
            ? item.coding_problems[0]
            : item.coding_problems;
          const pid = String(item.problem_id || prob?.id || '');
          if (!pid || seenPids.has(pid)) continue;
          seenPids.add(pid);
          dsaProblemIds.push(pid);
          dsaProblemTitles.set(pid, prob?.title || 'Problem');
        }
        return {
          sheetId: sheet.id,
          sheetTitle: sheet.title,
          sheetSlug: sheet.slug,
          sheetType,
          totalQuestions: dsaProblemIds.length,
          dsaProblemIds,
          dsaProblemTitles,
        };
      }

      const totalQuestions = await countSheetTotalQuestions(adminClient, sheet.id, sheetType);
      return {
        sheetId: sheet.id,
        sheetTitle: sheet.title,
        sheetSlug: sheet.slug,
        sheetType,
        totalQuestions,
        dsaProblemIds: [],
        dsaProblemTitles: new Map(),
      };
    })
  );

  return metaList;
}

interface CourseProgressComputed {
  courseId: string;
  courseTitle: string;
  totalLessons: number;
  completedLessons: number;
  pendingLessons: number;
  progressPct: number;
  latestActivityMs: number | null;
  completedInWindow: number;
  isCompleted: boolean;
}

async function loadStudentCourseProgress(
  adminClient: any,
  userId: string,
  windowStartMs?: number,
  windowEndMs?: number
): Promise<CourseProgressComputed[]> {
  const { data: enrollments } = await adminClient
    .from('enrollments')
    .select('course_id, enrolled_at, courses(id, title, lesson_count, is_deleted)')
    .eq('user_id', userId)
    .eq('status', 'approved');

  const activeCourses: Array<{ id: string; title: string; lessonCount: number }> = [];
  const seen = new Set<string>();
  for (const row of enrollments || []) {
    const courseObj = Array.isArray(row.courses) ? row.courses[0] : row.courses;
    if (!courseObj?.id || courseObj.is_deleted === true || seen.has(courseObj.id)) continue;
    seen.add(courseObj.id);
    activeCourses.push({
      id: String(courseObj.id),
      title: String(courseObj.title || 'Course'),
      lessonCount: Number(courseObj.lesson_count || 0),
    });
  }

  if (activeCourses.length === 0) return [];

  const courseIds = activeCourses.map((c) => c.id);
  const { data: lessonRows } = await adminClient
    .from('lessons')
    .select('id, course_id')
    .in('course_id', courseIds);

  const lessonsByCourse = new Map<string, string[]>();
  const allLessonIds: string[] = [];
  for (const cid of courseIds) lessonsByCourse.set(cid, []);
  for (const lesson of lessonRows || []) {
    const lid = String(lesson.id || '');
    const cid = String(lesson.course_id || '');
    if (!lid || !lessonsByCourse.has(cid)) continue;
    lessonsByCourse.get(cid)!.push(lid);
    allLessonIds.push(lid);
  }

  const completedMap = new Map<string, number>();
  if (allLessonIds.length > 0) {
    // Query all completed lessons for this student (avoids PostgREST URL length limits on large .in() lists)
    const allowedLessonSet = new Set(allLessonIds);
    const { data: progressRows } = await adminClient
      .from('lesson_progress')
      .select('lesson_id, completed_at')
      .eq('user_id', userId)
      .eq('completed', true)
      .limit(5000);

    for (const row of progressRows || []) {
      const lid = String(row.lesson_id || '');
      if (!lid || !allowedLessonSet.has(lid)) continue;
      const ts = row.completed_at ? new Date(row.completed_at).getTime() : NaN;
      completedMap.set(lid, Number.isFinite(ts) ? ts : 0);
    }
  }

  return activeCourses.map((course) => {
    const lessonIds = lessonsByCourse.get(course.id) || [];
    let completedLessons = 0;
    let completedInWindow = 0;
    let latestActivityMs: number | null = null;

    for (const lid of lessonIds) {
      if (!completedMap.has(lid)) continue;
      completedLessons++;
      const ts = completedMap.get(lid) || 0;
      if (ts > 0 && (latestActivityMs === null || ts > latestActivityMs)) {
        latestActivityMs = ts;
      }
      if (
        windowStartMs !== undefined &&
        windowEndMs !== undefined &&
        ts >= windowStartMs &&
        ts < windowEndMs
      ) {
        completedInWindow++;
      }
    }

    const totalLessons = Math.max(lessonIds.length, course.lessonCount, completedLessons);
    const pendingLessons = Math.max(0, totalLessons - completedLessons);
    const progressPct =
      totalLessons > 0 ? Math.min(100, Math.round((completedLessons / totalLessons) * 100)) : 0;

    return {
      courseId: course.id,
      courseTitle: course.title,
      totalLessons,
      completedLessons,
      pendingLessons,
      progressPct,
      latestActivityMs,
      completedInWindow,
      isCompleted: totalLessons > 0 && completedLessons >= totalLessons,
    };
  });
}

interface NormalizedSolveEvent {
  canonicalKey: string; // Deduplicates same problem across overlapping sheets
  sheetId: string;
  sheetTitle: string;
  title: string;
  solvedAtMs: number;
}

async function fetchUserSheetSolveEvents(
  adminClient: any,
  userId: string,
  sheets: EnrolledSheetMeta[]
): Promise<{
  eventsBySheet: Map<string, NormalizedSolveEvent[]>;
  uniqueSolvedKeys: Set<string>;
  uniqueTotalQuestions: number;
}> {
  const eventsBySheet = new Map<string, NormalizedSolveEvent[]>();
  const uniqueSolvedKeys = new Set<string>();
  const uniqueQuestionKeys = new Set<string>();

  const sheetByType = {
    dsa: sheets.filter((s) => s.dsaProblemIds.length > 0 || s.sheetType === 'DSA'),
    sql: sheets.filter((s) => s.sheetType === 'SQL'),
    roadmap: sheets.filter((s) => s.sheetType === 'ROADMAP'),
    aptitude: sheets.filter((s) => s.sheetType === 'APTITUDE'),
    tcs: sheets.filter((s) => s.sheetType === 'TCS_PREP'),
  };

  for (const s of sheets) {
    eventsBySheet.set(s.sheetId, []);
    if (s.dsaProblemIds.length > 0) {
      for (const pid of s.dsaProblemIds) {
        uniqueQuestionKeys.add(`dsa:${pid}`);
      }
    } else {
      for (let i = 0; i < s.totalQuestions; i++) {
        uniqueQuestionKeys.add(`${s.sheetType.toLowerCase()}:${s.sheetId}:${i}`);
      }
    }
  }

  const allDsaIdSet = new Set(sheetByType.dsa.flatMap((s) => s.dsaProblemIds));

  const [dsaSubsRes, sqlRes, roadmapRes, aptitudeRes, tcsRes] = await Promise.all([
    // Avoid massive .in('problem_id', ...) GET URLs (PostgREST 414 drops accepted solves across multi-sheet users)
    allDsaIdSet.size > 0
      ? adminClient
          .from('coding_submissions')
          .select('problem_id, created_at')
          .eq('student_id', userId)
          .eq('status', 'ACCEPTED')
          .order('created_at', { ascending: true })
          .limit(5000)
      : Promise.resolve({ data: [] }),
    sheetByType.sql.length > 0
      ? adminClient
          .from('coding_sheet_sql_progress')
          .select('sheet_id, question_number, solved_at, updated_at')
          .eq('user_id', userId)
          .eq('is_solved', true)
          .in('sheet_id', sheetByType.sql.map((s) => s.sheetId))
      : Promise.resolve({ data: [] }),
    sheetByType.roadmap.length > 0
      ? adminClient
          .from('coding_sheet_roadmap_progress')
          .select('sheet_id, problem_code, solved_at, updated_at')
          .eq('user_id', userId)
          .eq('is_solved', true)
          .in('sheet_id', sheetByType.roadmap.map((s) => s.sheetId))
      : Promise.resolve({ data: [] }),
    sheetByType.aptitude.length > 0
      ? adminClient
          .from('coding_sheet_aptitude_progress')
          .select('sheet_id, question_number, solved_at, updated_at')
          .eq('user_id', userId)
          .eq('is_solved', true)
          .in('sheet_id', sheetByType.aptitude.map((s) => s.sheetId))
      : Promise.resolve({ data: [] }),
    sheetByType.tcs.length > 0
      ? adminClient
          .from('coding_sheet_tcs_progress')
          .select('sheet_id, item_key, solved_at, updated_at')
          .eq('user_id', userId)
          .eq('is_solved', true)
          .in('sheet_id', sheetByType.tcs.map((s) => s.sheetId))
      : Promise.resolve({ data: [] }),
  ]);

  if (dsaSubsRes && 'error' in dsaSubsRes && dsaSubsRes.error) {
    console.warn('[EMAIL PROGRESS] coding_submissions query error:', dsaSubsRes.error.message);
  }

  // First accepted timestamp per DSA problem (avoids counting repeat accepted submissions)
  const earliestDsaSolved = new Map<string, number>();
  for (const row of dsaSubsRes.data || []) {
    const pid = String(row.problem_id || '');
    if (!pid || !allDsaIdSet.has(pid)) continue;
    const ts = new Date(row.created_at).getTime();
    if (!Number.isFinite(ts)) continue;
    const prev = earliestDsaSolved.get(pid);
    if (prev === undefined || ts < prev) earliestDsaSolved.set(pid, ts);
  }

  for (const s of sheetByType.dsa) {
    const list = eventsBySheet.get(s.sheetId)!;
    for (const pid of s.dsaProblemIds) {
      const ts = earliestDsaSolved.get(pid);
      if (ts === undefined) continue;
      const canonicalKey = `dsa:${pid}`;
      uniqueSolvedKeys.add(canonicalKey);
      list.push({
        canonicalKey,
        sheetId: s.sheetId,
        sheetTitle: s.sheetTitle,
        title: s.dsaProblemTitles.get(pid) || 'Problem',
        solvedAtMs: ts,
      });
    }
  }

  const sheetTitleMap = new Map(sheets.map((s) => [s.sheetId, s.sheetTitle]));

  const pushTypedRows = (
    rows: any[],
    prefix: string,
    getItemId: (r: any) => string,
    getTitle: (r: any) => string
  ) => {
    for (const row of rows || []) {
      const sid = String(row.sheet_id || '');
      const itemId = getItemId(row);
      const list = eventsBySheet.get(sid);
      if (!list || !itemId) continue;
      const ts = new Date(row.solved_at || row.updated_at || Date.now()).getTime();
      const canonicalKey = `${prefix}:${sid}:${itemId}`;
      uniqueSolvedKeys.add(canonicalKey);
      list.push({
        canonicalKey,
        sheetId: sid,
        sheetTitle: sheetTitleMap.get(sid) || 'Coding Sheet',
        title: getTitle(row),
        solvedAtMs: Number.isFinite(ts) ? ts : Date.now(),
      });
    }
  };

  pushTypedRows(sqlRes.data, 'sql', (r) => String(r.question_number), (r) => `SQL Question #${r.question_number}`);
  pushTypedRows(roadmapRes.data, 'roadmap', (r) => String(r.problem_code), (r) => `Roadmap ${r.problem_code}`);
  pushTypedRows(aptitudeRes.data, 'aptitude', (r) => String(r.question_number), (r) => `Aptitude #${r.question_number}`);
  pushTypedRows(tcsRes.data, 'tcs_prep', (r) => String(r.item_key), (r) => `TCS Prep ${r.item_key}`);

  return {
    eventsBySheet,
    uniqueSolvedKeys,
    uniqueTotalQuestions: uniqueQuestionKeys.size,
  };
}

function dedupeRecentEvents(eventsBySheet: Map<string, NormalizedSolveEvent[]>): NormalizedSolveEvent[] {
  const byCanonical = new Map<string, NormalizedSolveEvent>();
  for (const events of eventsBySheet.values()) {
    for (const ev of events) {
      const existing = byCanonical.get(ev.canonicalKey);
      if (!existing || ev.solvedAtMs > existing.solvedAtMs) {
        byCanonical.set(ev.canonicalKey, ev);
      }
    }
  }
  return Array.from(byCanonical.values()).sort((a, b) => b.solvedAtMs - a.solvedAtMs);
}

/**
 * Fetch verified contests happening during the current IST week from the app's
 * existing CDN-cached `/api/coding/contests` endpoint (called ONCE per batch).
 * Returns [] cleanly on any network error; never fabricates deadlines or status.
 */
export async function fetchVerifiedWeeklyContests(
  siteUrl: string,
  now: Date = new Date()
): Promise<WeeklyContestCardItem[]> {
  const cleanBase = siteUrl.replace(/\/+$/, '');
  if (!cleanBase || cleanBase.startsWith('http://localhost')) {
    return [];
  }

  try {
    const res = await fetch(`${cleanBase}/api/coding/contests`, {
      signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const payload = await res.json();
    const rawList = Array.isArray(payload?.contests) ? payload.contests : [];

    // Compute remaining current IST week (today through Sunday 23:59:59 IST)
    const nowMs = now.getTime();
    const todayKey = getLocalDateKey(now, 'Asia/Kolkata');
    const todayStartMs = new Date(`${todayKey}T00:00:00+05:30`).getTime();
    const weekdayLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
    }).format(now);
    const weekdayOffsetMap: Record<string, number> = {
      Mon: 6,
      Tue: 5,
      Wed: 4,
      Thu: 3,
      Fri: 2,
      Sat: 1,
      Sun: 0,
    };
    const daysUntilSundayEnd = (weekdayOffsetMap[weekdayLabel] ?? 6) + 1;
    const weekEndMs = todayStartMs + daysUntilSundayEnd * 24 * 60 * 60 * 1000;

    return rawList
      .filter((c: any) => {
        const startTime = Number(c?.startTime);
        const endTime = Number(c?.endTime);
        return (
          typeof c?.title === 'string' &&
          c.title.trim().length > 0 &&
          typeof c?.platform === 'string' &&
          Number.isFinite(startTime) &&
          Number.isFinite(endTime) &&
          endTime >= nowMs &&
          startTime <= weekEndMs &&
          isSafeExternalUrl(c?.registerUrl, { verifiedContestHostOnly: true })
        );
      })
      .sort((a: any, b: any) => Number(a.startTime) - Number(b.startTime))
      .slice(0, 6)
      .map((c: any) => ({
        title: String(c.title).trim(),
        platform: String(c.platform).trim(),
        startTimeIstLabel: formatIstDateTime(Number(c.startTime), 'Asia/Kolkata'),
        registerUrl: String(c.registerUrl).trim(),
        registrationStatus:
          c.status === 'LIVE' ? 'Live now (registration not tracked)' : 'Not tracked',
        deadlineLabel: null,
      }));
  } catch {
    return [];
  }
}

/**
 * Compute daily progress digest stats for one enrolled student using a rolling 24-hour window.
 */
export async function getStudentDailyDigestStats(
  adminClient: any,
  userId: string,
  dateKeyOrNow: string | Date
): Promise<StudentDailyDigestStats> {
  const sheets = await loadEnrolledSheetMetadata(adminClient, userId);
  if (sheets.length === 0) {
    return {
      solvedToday: 0,
      totalSolvedAcrossSheets: 0,
      totalQuestionsAcrossSheets: 0,
      remainingQuestions: 0,
      progressPct: 0,
      recentCompleted: [],
      enrolledSheetsCount: 0,
    };
  }

  const { eventsBySheet, uniqueSolvedKeys, uniqueTotalQuestions } = await fetchUserSheetSolveEvents(
    adminClient,
    userId,
    sheets
  );
  const nowRef =
    dateKeyOrNow instanceof Date
      ? dateKeyOrNow
      : new Date(`${dateKeyOrNow}T08:00:00+05:30`);
  const window24h = getRolling24HourWindow(nowRef, 'Asia/Kolkata');

  const dedupedEvents = dedupeRecentEvents(eventsBySheet);
  const windowEvents = dedupedEvents.filter(
    (e) => e.solvedAtMs >= window24h.startMs && e.solvedAtMs <= window24h.endMs
  );

  const totalSolved = uniqueSolvedKeys.size;
  const totalQuestions = Math.max(totalSolved, uniqueTotalQuestions);
  const remaining = Math.max(0, totalQuestions - totalSolved);
  const progressPct = totalQuestions > 0 ? Math.min(100, Math.round((totalSolved / totalQuestions) * 100)) : 0;

  return {
    solvedToday: windowEvents.length,
    totalSolvedAcrossSheets: totalSolved,
    totalQuestionsAcrossSheets: totalQuestions,
    remainingQuestions: remaining,
    progressPct,
    recentCompleted: windowEvents.slice(0, 6).map((e) => ({ title: e.title, sheetTitle: e.sheetTitle })),
    enrolledSheetsCount: sheets.length,
  };
}

export interface SheetLeaderboardSnapshot {
  rankByUserId: Map<string, number>;
  totalSolvers: number;
}

/**
 * Fetch individual coding sheet leaderboard ranks using the EXACT same
 * `get_sheet_community_stats` RPC that powers the Sheet Leaderboard & Top Performers UI.
 * Cached per sheetId within a batch so each sheet RPC executes at most once across all students.
 * Never exposes other users' names, emails, or avatars.
 */
async function loadSheetLeaderboardSnapshot(
  adminClient: any,
  sheetId: string,
  sheetType: string,
  cache?: Map<string, SheetLeaderboardSnapshot>
): Promise<SheetLeaderboardSnapshot | null> {
  if (cache?.has(sheetId)) {
    return cache.get(sheetId)!;
  }
  if (typeof adminClient.rpc !== 'function') {
    return null;
  }

  try {
    const { data, error } = await adminClient.rpc('get_sheet_community_stats', {
      p_sheet_id: sheetId,
      p_sheet_type: sheetType,
      p_limit: 100,
    });
    if (error || !data) return null;

    const topSolvers = Array.isArray(data?.top_solvers) ? data.top_solvers : [];
    const rankByUserId = new Map<string, number>();
    topSolvers.forEach((entry: any, idx: number) => {
      const uid = String(entry?.user_id || '');
      if (uid && !rankByUserId.has(uid)) {
        rankByUserId.set(uid, idx + 1);
      }
    });

    const snapshot: SheetLeaderboardSnapshot = {
      rankByUserId,
      totalSolvers: Number(data?.total_solvers || topSolvers.length || 0),
    };
    cache?.set(sheetId, snapshot);
    return snapshot;
  } catch {
    return null;
  }
}

/**
 * Build the streamlined Daily Learning Report email payload (Mon–Sat):
 * - NO courses/lessons section
 * - Rolling 24-hour solved count in Asia/Kolkata
 * - Individual Coding Sheet cards with exact per-sheet leaderboard rank (pending prioritized first)
 * - TODAY-ONLY contests in Asia/Kolkata (hidden completely if none scheduled today)
 */
export async function getStudentDailyReportData(args: {
  adminClient: any;
  userId: string;
  studentName: string;
  dateKey: string;
  dateLabel: string;
  siteUrl: string;
  weeklyContests: WeeklyContestCardItem[];
  links: EmailFooterLinks;
  now?: Date;
  sheetLeaderboardCache?: Map<string, SheetLeaderboardSnapshot>;
  battleCountCache?: Map<string, number>; // Deprecated/ignored (kept for caller compatibility)
}): Promise<DailyStudentReportEmailData> {
  const {
    adminClient,
    userId,
    studentName,
    dateLabel,
    siteUrl,
    weeklyContests,
    links,
    now = new Date(),
    sheetLeaderboardCache,
  } = args;
  const cleanSiteUrl = siteUrl.replace(/\/+$/, '');
  const window24h = getRolling24HourWindow(now, 'Asia/Kolkata');
  const todayKey = getLocalDateKey(now, 'Asia/Kolkata');

  // Double-enforce today-only IST filtering even when contests are passed directly
  const todayContests = weeklyContests.filter((ct) => {
    if (typeof ct.startTimeMs === 'number' && Number.isFinite(ct.startTimeMs)) {
      return getLocalDateKey(new Date(ct.startTimeMs), 'Asia/Kolkata') === todayKey;
    }
    return true;
  });

  const sheets = await loadEnrolledSheetMetadata(adminClient, userId);

  let solvedLast24h = 0;
  let totalSolvedAcrossSheets = 0;
  let remainingAcrossSheets = 0;
  let overallSheetProgressPct = 0;
  let recentCompleted: Array<{ title: string; sheetTitle: string }> = [];
  let sheetCards: DailySheetProgressItem[] = [];

  if (sheets.length > 0) {
    const [{ eventsBySheet, uniqueSolvedKeys, uniqueTotalQuestions }, leaderboardSnapshots] =
      await Promise.all([
        fetchUserSheetSolveEvents(adminClient, userId, sheets),
        Promise.all(
          sheets.map((s) =>
            loadSheetLeaderboardSnapshot(adminClient, s.sheetId, s.sheetType, sheetLeaderboardCache)
          )
        ),
      ]);

    const dedupedEvents = dedupeRecentEvents(eventsBySheet);
    const last24hEvents = dedupedEvents.filter(
      (e) => e.solvedAtMs >= window24h.startMs && e.solvedAtMs <= window24h.endMs
    );
    solvedLast24h = last24hEvents.length;
    recentCompleted = last24hEvents.slice(0, 6).map((e) => ({ title: e.title, sheetTitle: e.sheetTitle }));

    totalSolvedAcrossSheets = uniqueSolvedKeys.size;
    const totalQuestions = Math.max(totalSolvedAcrossSheets, uniqueTotalQuestions);
    remainingAcrossSheets = Math.max(0, totalQuestions - totalSolvedAcrossSheets);
    overallSheetProgressPct =
      totalQuestions > 0 ? Math.min(100, Math.round((totalSolvedAcrossSheets / totalQuestions) * 100)) : 0;

    // Prioritize sheets with pending questions: in-progress pending first (most recently active), then untouched pending, then completed last
    const decorated = sheets.map((s, idx) => {
      const evs = [...(eventsBySheet.get(s.sheetId) || [])].sort((a, b) => b.solvedAtMs - a.solvedAtMs);
      const solved = evs.length;
      const total = Math.max(solved, s.totalQuestions);
      const remaining = Math.max(0, total - solved);
      const pct = total > 0 ? Math.min(100, Math.round((solved / total) * 100)) : 0;
      const ref = encodeURIComponent(s.sheetSlug || s.sheetId);
      const sheetUrl = `${cleanSiteUrl}/code-arena/sheets/${ref}`;
      const latestSolveMs = evs[0]?.solvedAtMs || 0;
      const snap = leaderboardSnapshots[idx];
      const leaderboardRank = snap?.rankByUserId.get(userId) ?? null;
      const totalSolvers = snap?.totalSolvers ?? null;

      return {
        latestSolveMs,
        card: {
          sheetTitle: s.sheetTitle,
          sheetUrl,
          leaderboardUrl: sheetUrl,
          totalQuestions: total,
          solvedQuestions: solved,
          remainingQuestions: remaining,
          progressPct: pct,
          recentSolved: evs.slice(0, 3).map((e) => e.title),
          leaderboardRank,
          totalSolvers,
        },
      };
    });

    decorated.sort((a, b) => {
      const aHasPending = a.card.remainingQuestions > 0 ? 1 : 0;
      const bHasPending = b.card.remainingQuestions > 0 ? 1 : 0;
      if (aHasPending !== bHasPending) return bHasPending - aHasPending;
      if (aHasPending === 1) {
        const aStarted = a.card.solvedQuestions > 0 ? 1 : 0;
        const bStarted = b.card.solvedQuestions > 0 ? 1 : 0;
        if (aStarted !== bStarted) return bStarted - aStarted;
        if (a.latestSolveMs !== b.latestSolveMs) return b.latestSolveMs - a.latestSolveMs;
      }
      return b.card.remainingQuestions - a.card.remainingQuestions;
    });

    sheetCards = decorated.map((d) => d.card);
  }

  const activitySummary =
    solvedLast24h > 0
      ? `You solved ${solvedLast24h} question${solvedLast24h === 1 ? '' : 's'} in the last 24 hours (${window24h.windowLabelIst}).`
      : `0 questions solved in the last 24 hours (${window24h.windowLabelIst}).`;

  return {
    studentName,
    dateLabel,
    windowLabelIst: window24h.windowLabelIst,
    activitySummary,
    sheets: sheetCards,
    contests: todayContests,
    solvedLast24h,
    solvedToday: solvedLast24h,
    totalSolvedAcrossSheets,
    remainingAcrossSheets,
    overallSheetProgressPct,
    recentCompleted,
    siteUrl: cleanSiteUrl,
    links,
  };
}

/**
 * Authoritative student leaderboard rank matching `src/app/(dashboard)/leaderboard/page.tsx`.
 * Returns null if the user is not currently eligible for the student leaderboard.
 */
async function computeAuthoritativeStudentRank(
  adminClient: any,
  profile: { role?: string | null; is_verified?: boolean | null; last_login_at?: string | null; xp?: number | null } | null
): Promise<number | null> {
  if (!profile) return null;
  const xp = Number(profile.xp || 0);
  const eligible =
    String(profile.role || '').toLowerCase() === 'student' &&
    profile.is_verified === true &&
    (Boolean(profile.last_login_at) || xp > 0);
  if (!eligible) return null;

  let query = adminClient
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'student')
    .eq('is_verified', true)
    .or('last_login_at.not.is.null,xp.gt.0')
    .gt('xp', xp);

  const superAdminEmail = (process.env.SUPER_ADMIN_EMAIL || '').trim();
  if (superAdminEmail) {
    query = query.neq('email', superAdminEmail);
  }

  const { count, error } = await query;
  if (error) return null;
  return Number(count || 0) + 1;
}

async function safeCountContestRegistrations(
  adminClient: any,
  userId: string,
  startIso: string,
  endIso: string
): Promise<number> {
  try {
    const res = await adminClient
      .from('contest_registrations')
      .select('id')
      .eq('user_id', userId)
      .gte('created_at', startIso)
      .lt('created_at', endIso);
    if (res?.error) {
      if (isMissingRelationError(res.error)) return 0;
      return 0;
    }
    return Array.isArray(res?.data) ? res.data.length : 0;
  } catch {
    return 0;
  }
}

async function safeGetPreviousWeekRank(
  adminClient: any,
  userId: string,
  prevWeekStartKey: string
): Promise<number | null> {
  try {
    const res = await adminClient
      .from('weekly_leaderboard_snapshots')
      .select('rank')
      .eq('user_id', userId)
      .eq('week_start_ist', prevWeekStartKey)
      .maybeSingle();
    if (res?.error && isMissingRelationError(res.error)) return null;
    return typeof res?.data?.rank === 'number' ? res.data.rank : null;
  } catch {
    return null;
  }
}

/**
 * Compute weekly consolidated learning wrap-up with strict separation between
 * Smart Learn progress, weekly XP vs lifetime XP, real badges, leaderboard rank,
 * and external coding platform stats (no double-counting, no fabrication).
 */
export async function getStudentWeeklyDigestStats(
  adminClient: any,
  userId: string,
  now: Date = new Date()
): Promise<StudentWeeklyDigestStats> {
  const window = getWeeklyIstWindow(now);
  const startMs = new Date(window.startIso).getTime();
  const endMs = new Date(window.endIso).getTime();
  const prevWeekStartKey = getLocalDateKey(
    new Date(startMs - 7 * 24 * 60 * 60 * 1000),
    'Asia/Kolkata'
  );

  const [
    sheets,
    courseProgress,
    externalAccountsRes,
    contestsParticipated,
    submissionsRes,
    badgesRes,
    xpLogRes,
    profileRes,
    previousWeekRank,
  ] = await Promise.all([
    loadEnrolledSheetMetadata(adminClient, userId),
    loadStudentCourseProgress(adminClient, userId, startMs, endMs),
    adminClient
      .from('student_external_accounts')
      .select('platform, username, problems_solved, rating, rank, last_synced_at, metadata')
      .eq('student_id', userId)
      .in('platform', ['LEETCODE', 'CODEFORCES', 'CODECHEF']),
    safeCountContestRegistrations(adminClient, userId, window.startIso, window.endIso),
    adminClient
      .from('coding_submissions')
      .select('problem_id')
      .eq('student_id', userId)
      .gte('created_at', window.startIso)
      .lt('created_at', window.endIso),
    adminClient
      .from('user_badges')
      .select('earned_at, badges(name, description)')
      .eq('user_id', userId)
      .gte('earned_at', window.startIso)
      .lt('earned_at', window.endIso),
    adminClient
      .from('xp_log')
      .select('xp_amount')
      .eq('user_id', userId)
      .gte('created_at', window.startIso)
      .lt('created_at', window.endIso),
    adminClient
      .from('profiles')
      .select('id, xp, role, is_verified, last_login_at, email')
      .eq('id', userId)
      .maybeSingle(),
    safeGetPreviousWeekRank(adminClient, userId, prevWeekStartKey),
  ]);

  const { eventsBySheet, uniqueSolvedKeys, uniqueTotalQuestions } = await fetchUserSheetSolveEvents(
    adminClient,
    userId,
    sheets
  );

  const dayCounts = new Map<string, number>();
  for (const key of window.dayKeys) dayCounts.set(key, 0);

  const dedupedEvents = dedupeRecentEvents(eventsBySheet);
  const weeklyUniqueEvents = dedupedEvents.filter((e) => e.solvedAtMs >= startMs && e.solvedAtMs < endMs);
  for (const ev of weeklyUniqueEvents) {
    const key = getLocalDateKey(new Date(ev.solvedAtMs), 'Asia/Kolkata');
    if (dayCounts.has(key)) {
      dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
    }
  }

  const dailyActivity = window.dayKeys.map((key) => {
    const dt = new Date(`${key}T12:00:00+05:30`);
    const label = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
    }).format(dt);
    return { label, count: dayCounts.get(key) || 0 };
  });

  let bestDayLabel: string | null = null;
  let bestDayCount = 0;
  for (const day of dailyActivity) {
    if (day.count > bestDayCount) {
      bestDayCount = day.count;
      bestDayLabel = day.label;
    }
  }

  const sheetBreakdown: WeeklySheetProgressItem[] = sheets.map((s) => {
    const evs = eventsBySheet.get(s.sheetId) || [];
    const solved = evs.length;
    const total = Math.max(solved, s.totalQuestions);
    const solvedThisWeek = evs.filter((e) => e.solvedAtMs >= startMs && e.solvedAtMs < endMs).length;
    return {
      sheetTitle: s.sheetTitle,
      solved,
      total,
      progressPct: total > 0 ? Math.min(100, Math.round((solved / total) * 100)) : 0,
      solvedThisWeek,
    };
  });

  const courseBreakdown: WeeklyCourseProgressItem[] = courseProgress.map((c) => ({
    courseTitle: c.courseTitle,
    completedLessons: c.completedLessons,
    totalLessons: c.totalLessons,
    progressPct: c.progressPct,
    completedThisWeek: c.completedInWindow,
    isCompleted: c.isCompleted,
  }));

  const coursesProgressedCount = courseBreakdown.filter((c) => c.completedThisWeek > 0).length;
  const coursesCompletedCount = courseBreakdown.filter((c) => c.isCompleted).length;
  const sheetsProgressedCount = sheetBreakdown.filter((s) => s.solvedThisWeek > 0).length;
  const sheetsCompletedCount = sheetBreakdown.filter((s) => s.total > 0 && s.solved >= s.total).length;

  const attemptedProblemIds = new Set<string>(
    (submissionsRes.data || [])
      .map((r: any) => String(r.problem_id || ''))
      .filter(Boolean)
  );
  const totalAttemptedThisWeek = attemptedProblemIds.size;

  const badgesEarnedThisWeek: WeeklyBadgeItem[] = [];
  for (const row of badgesRes.data || []) {
    const bObj = Array.isArray(row.badges) ? row.badges[0] : row.badges;
    if (bObj?.name) {
      badgesEarnedThisWeek.push({
        name: String(bObj.name),
        description: bObj.description ? String(bObj.description) : null,
      });
    }
  }

  const weeklyXpEarned = (xpLogRes.data || []).reduce(
    (sum: number, row: any) => sum + (Number(row.xp_amount) || 0),
    0
  );
  const profileRow = profileRes?.data || null;
  const lifetimeXp = Number(profileRow?.xp || 0);
  const currentRank = await computeAuthoritativeStudentRank(adminClient, profileRow);

  // External platforms tracked strictly separately from Smart Learn totals
  const externalPlatforms: ExternalPlatformWeeklySummary[] = (externalAccountsRes.data || []).map(
    (acct: any) => {
      const meta = acct.metadata && typeof acct.metadata === 'object' ? acct.metadata : {};
      const contestStats = meta.contest_stats && typeof meta.contest_stats === 'object' ? meta.contest_stats : {};
      const dailyMap =
        acct.platform === 'LEETCODE'
          ? meta.lc_daily_activity
          : acct.platform === 'CODEFORCES'
            ? meta.cf_daily_activity
            : meta.cc_daily_activity;

      let solvedThisWeek: number | null = null;
      if (dailyMap && typeof dailyMap === 'object') {
        solvedThisWeek = window.dayKeys.reduce(
          (sum, key) => sum + (Number((dailyMap as Record<string, unknown>)[key]) || 0),
          0
        );
      }

      const contestsTotal =
        typeof contestStats.totalContests === 'number'
          ? contestStats.totalContests
          : Array.isArray(meta.contest_history)
            ? meta.contest_history.filter((c: any) => c?.attended).length
            : null;

      return {
        platform: acct.platform,
        handle: acct.username || '',
        totalSolved: typeof acct.problems_solved === 'number' ? acct.problems_solved : null,
        rating: typeof acct.rating === 'number' ? acct.rating : null,
        rank: acct.rank || null,
        solvedThisWeek,
        contestsTotal,
        lastSyncedAt: acct.last_synced_at || null,
      };
    }
  );

  const totalSolvedAcrossSheets = uniqueSolvedKeys.size;
  const totalQuestionsAcrossSheets = Math.max(totalSolvedAcrossSheets, uniqueTotalQuestions);
  const overallCompletionPct =
    totalQuestionsAcrossSheets > 0
      ? Math.min(100, Math.round((totalSolvedAcrossSheets / totalQuestionsAcrossSheets) * 100))
      : 0;

  let bestAchievement: string | null = null;
  if (coursesCompletedCount > 0 && courseBreakdown.some((c) => c.isCompleted && c.completedThisWeek > 0)) {
    const c = courseBreakdown.find((item) => item.isCompleted && item.completedThisWeek > 0)!;
    bestAchievement = `Completed course "${c.courseTitle}"!`;
  } else if (badgesEarnedThisWeek.length > 0) {
    bestAchievement = `Earned the "${badgesEarnedThisWeek[0].name}" badge!`;
  } else if (bestDayLabel && bestDayCount > 0) {
    bestAchievement = `Solved ${bestDayCount} sheet question${bestDayCount === 1 ? '' : 's'} on ${bestDayLabel}.`;
  } else if (weeklyXpEarned > 0) {
    bestAchievement = `Earned +${weeklyXpEarned} XP on Debuggerzz this week.`;
  }

  const nextGoals: string[] = [];
  const incompleteCourse = courseBreakdown.find((c) => c.totalLessons > c.completedLessons);
  if (incompleteCourse) {
    const remaining = incompleteCourse.totalLessons - incompleteCourse.completedLessons;
    nextGoals.push(`Complete ${Math.min(2, remaining)} lesson${remaining === 1 ? '' : 's'} in ${incompleteCourse.courseTitle} (${remaining} remaining).`);
  }
  const incompleteSheet = sheetBreakdown.find((s) => s.total > s.solved);
  if (incompleteSheet) {
    const remaining = incompleteSheet.total - incompleteSheet.solved;
    nextGoals.push(`Solve ${Math.min(3, remaining)} question${remaining === 1 ? '' : 's'} in ${incompleteSheet.sheetTitle} (${remaining} remaining).`);
  }
  if (nextGoals.length === 0 && (coursesProgressedCount > 0 || sheetsProgressedCount > 0)) {
    nextGoals.push('Explore a new course or coding sheet on Debuggerzz to keep building momentum.');
  }

  const formatShort = (key: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${key}T12:00:00+05:30`));

  return {
    weekStartDateKey: window.weekStartDateKey,
    weekLabel: `${formatShort(window.weekStartDateKey)} – ${formatShort(window.weekEndDateKey)}`,
    totalSolvedThisWeek: weeklyUniqueEvents.length,
    totalAttemptedThisWeek,
    totalEnrolledSheets: sheets.length,
    totalSolvedAcrossSheets,
    totalQuestionsAcrossSheets,
    overallCompletionPct,
    dailyActivity,
    bestDayLabel,
    bestDayCount,
    sheetBreakdown,
    courseBreakdown,
    coursesProgressedCount,
    coursesCompletedCount,
    sheetsProgressedCount,
    sheetsCompletedCount,
    badgesEarnedThisWeek,
    weeklyXpEarned,
    lifetimeXp,
    currentRank,
    previousWeekRank,
    bestAchievement,
    nextGoals,
    externalPlatforms,
    contestsParticipated,
  };
}
