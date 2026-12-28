import { getLocalDateKey, getIstDayBounds, getWeeklyIstWindow } from './config';
import type {
  ExternalPlatformWeeklySummary,
  WeeklySheetProgressItem,
} from './templates';

interface SheetRow {
  id: string;
  title: string;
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

interface EnrolledSheetMeta {
  sheetId: string;
  sheetTitle: string;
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
    .select('sheet_id, coding_sheets(id, title, sheet_type)')
    .eq('user_id', userId);

  const sheets: SheetRow[] = [];
  for (const row of enrollments || []) {
    const sheetObj = Array.isArray(row.coding_sheets) ? row.coding_sheets[0] : row.coding_sheets;
    if (sheetObj?.id) {
      sheets.push({
        id: sheetObj.id,
        title: sheetObj.title || 'Coding Sheet',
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

        const dsaProblemIds: string[] = [];
        const dsaProblemTitles = new Map<string, string>();
        for (const item of links || []) {
          const prob = Array.isArray(item.coding_problems)
            ? item.coding_problems[0]
            : item.coding_problems;
          const pid = String(item.problem_id || prob?.id || '');
          if (!pid) continue;
          dsaProblemIds.push(pid);
          dsaProblemTitles.set(pid, prob?.title || 'Problem');
        }
        return {
          sheetId: sheet.id,
          sheetTitle: sheet.title,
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
        sheetType,
        totalQuestions,
        dsaProblemIds: [],
        dsaProblemTitles: new Map(),
      };
    })
  );

  return metaList;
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

  const allDsaIds = Array.from(new Set(sheetByType.dsa.flatMap((s) => s.dsaProblemIds)));

  const [dsaSubsRes, sqlRes, roadmapRes, aptitudeRes, tcsRes] = await Promise.all([
    allDsaIds.length > 0
      ? adminClient
          .from('coding_submissions')
          .select('problem_id, created_at')
          .eq('student_id', userId)
          .eq('status', 'ACCEPTED')
          .in('problem_id', allDsaIds)
          .order('created_at', { ascending: true })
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

  // First accepted timestamp per DSA problem (avoids counting repeat accepted submissions)
  const earliestDsaSolved = new Map<string, number>();
  for (const row of dsaSubsRes.data || []) {
    const pid = String(row.problem_id || '');
    const ts = new Date(row.created_at).getTime();
    if (!pid || !Number.isFinite(ts)) continue;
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
 * Compute daily progress digest stats for one enrolled student in Asia/Kolkata.
 */
export async function getStudentDailyDigestStats(
  adminClient: any,
  userId: string,
  dateKey: string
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
  const { startIso, endIso } = getIstDayBounds(dateKey);
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();

  const dedupedEvents = dedupeRecentEvents(eventsBySheet);
  const todayEvents = dedupedEvents.filter((e) => e.solvedAtMs >= startMs && e.solvedAtMs < endMs);

  const totalSolved = uniqueSolvedKeys.size;
  const totalQuestions = Math.max(totalSolved, uniqueTotalQuestions);
  const remaining = Math.max(0, totalQuestions - totalSolved);
  const progressPct = totalQuestions > 0 ? Math.min(100, Math.round((totalSolved / totalQuestions) * 100)) : 0;

  return {
    solvedToday: todayEvents.length,
    totalSolvedAcrossSheets: totalSolved,
    totalQuestionsAcrossSheets: totalQuestions,
    remainingQuestions: remaining,
    progressPct,
    recentCompleted: todayEvents.slice(0, 6).map((e) => ({ title: e.title, sheetTitle: e.sheetTitle })),
    enrolledSheetsCount: sheets.length,
  };
}

/**
 * Compute weekly consolidated progress summary with strict separation between
 * Smart Learn sheet progress and external coding platform stats (no double-counting).
 */
export async function getStudentWeeklyDigestStats(
  adminClient: any,
  userId: string,
  now: Date = new Date()
): Promise<StudentWeeklyDigestStats> {
  const window = getWeeklyIstWindow(now);
  const startMs = new Date(window.startIso).getTime();
  const endMs = new Date(window.endIso).getTime();

  const [sheets, externalAccountsRes, contestRegsRes] = await Promise.all([
    loadEnrolledSheetMetadata(adminClient, userId),
    adminClient
      .from('student_external_accounts')
      .select('platform, username, problems_solved, rating, rank, last_synced_at, metadata')
      .eq('student_id', userId)
      .in('platform', ['LEETCODE', 'CODEFORCES', 'CODECHEF']),
    adminClient
      .from('contest_registrations')
      .select('id, platform, verified_at, created_at')
      .eq('user_id', userId)
      .gte('created_at', window.startIso)
      .lt('created_at', window.endIso),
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

  // Count distinct contest registrations logged on Smart Learn this week (no double-counting)
  const contestsParticipated = (contestRegsRes.data || []).length;

  const totalSolvedAcrossSheets = uniqueSolvedKeys.size;
  const totalQuestionsAcrossSheets = Math.max(totalSolvedAcrossSheets, uniqueTotalQuestions);
  const overallCompletionPct =
    totalQuestionsAcrossSheets > 0
      ? Math.min(100, Math.round((totalSolvedAcrossSheets / totalQuestionsAcrossSheets) * 100))
      : 0;

  const formatShort = (key: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
    }).format(new Date(`${key}T12:00:00+05:30`));

  return {
    weekLabel: `${formatShort(window.weekStartDateKey)} – ${formatShort(window.weekEndDateKey)}`,
    totalSolvedThisWeek: weeklyUniqueEvents.length,
    totalEnrolledSheets: sheets.length,
    totalSolvedAcrossSheets,
    totalQuestionsAcrossSheets,
    overallCompletionPct,
    dailyActivity,
    bestDayLabel,
    bestDayCount,
    sheetBreakdown,
    externalPlatforms,
    contestsParticipated,
  };
}

