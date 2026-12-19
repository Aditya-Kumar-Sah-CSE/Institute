'use client';

import '@/lib/monacoInit';
import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useBattleArenaRealtime } from '../hooks/useBattleRealtime';
import { resolveRealtimeFallbackPollMs } from '../lib/battleRealtime';
import {
  createLatestRequestGuard,
  isActiveParticipatingBattleStatus,
  mergeMonotonicBattleState,
} from '../lib/battleStateMachine';
import {
  createViolationBurstDeduper,
  deriveParticipantAntiCheatStatus,
  isAntiCheatEventEnabledForConfig,
  mapAntiCheatEventType,
} from '../lib/battleAntiCheat';
import LeaveBattleConfirmModal from './LeaveBattleConfirmModal';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import {
  Swords,
  Trophy,
  Copy,
  Code2,
  Play,
  CheckCircle2,
  ExternalLink,
  BarChart2,
  Check,
  History,
  Send,
  Bell,
  UserCircle,
  Maximize2,
  Minimize2,
  RotateCcw,
  Terminal,
  Trash2,
  LoaderCircle,
  XCircle,
  AlertTriangle,
  Flame,
  ArrowLeft,
  X,
  Download,
  Share2,
  Shield,
  ChevronDown,
  FileImage,
  FileCode,
  Image as ImageIcon,
  CheckSquare,
  CircleDot,
  Clock,
  ArrowRight,
  PartyPopper,
  Lock,
  ShieldAlert,
  LogOut,
  ShieldCheck,
  Columns2,
} from 'lucide-react';
import type { CodeLanguage, NormalizedExecutionResult } from '../types';
import { getMcqLanguageForMode, MCQ_OPTION_LABELS, parseMcqProblem } from '../lib/mcq';
import { shouldHideBattleExplanation, sortBattleParticipants } from '../lib/battleService';
import { isExactBattleCreator } from '../utils/battleUtils';
import { normalizeCertificateImageHref, resolveBattleSignatoryDefaults } from '../lib/battleBranding';
import { hydrateBattleConfig } from '../lib/battleConfig';
import {
  formatExactElapsedMs,
  formatExactTimestamp,
  LEADERBOARD_PAGE_SIZE,
  LeaderboardPaginationBar,
  LeaderboardPodium,
} from '@/components/shared/LeaderboardPodium';
import BattleLobby from './BattleLobby';
import BattleHostDashboard from './BattleHostDashboard';
import BattleTimer from './BattleTimer';
import BattleEndScreen from './BattleEndScreen';
import BattleAnalyticsView from './BattleAnalyticsView';
import ProblemStatementRenderer from './ProblemStatementRenderer';
import MarkdownRenderer from '@/components/ui/MarkdownRenderer';
import { saveDraft, getDraft } from '../storage/problemStorage';
import { downloadSvgAsImage, downloadSvgAsVector } from '@/lib/utils/certificateExporter';
import PremiumCertificateSvg from './PremiumCertificateSvg';
import LeaderboardCelebration from '@/components/shared/LeaderboardCelebration';
import BattleWinnerAnnouncement from '@/components/shared/BattleWinnerAnnouncement';
import './CodeArena.css';
import { registerMonacoIntelliSense, intelliSenseEditorOptions } from '../lib/monacoIntelliSense';
import {
  saveLocalStorageBackup,
  buildBackupKey,
  clearLocalStorageBackup,
  restoreBackupIfNewer,
  VersionTracker,
} from '../lib/saveManager';
import {
  createBattleClipboardProps,
  recordInternalCopy,
} from '../lib/clipboardPolicy';

const Editor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => <div className="code-editor-loading">Loading battle workspace editor…</div>,
});

const starters: Record<CodeLanguage, string> = {
  cpp17: '#include <iostream>\nusing namespace std;\n\nint main() {\n    ios_base::sync_with_stdio(false);\n    cin.tie(NULL);\n    // Write your battle solution here\n    return 0;\n}',
  c: '#include <stdio.h>\n\nint main(void) {\n    // Write your battle solution here\n    return 0;\n}',
  java: 'import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        // Write your battle solution here\n    }\n}',
  python: 'def solve():\n    # Write your battle solution here\n    pass\n\nif __name__ == "__main__":\n    solve()\n',
  javascript: "'use strict';\nfunction main() {\n    // Write your battle solution here\n}\nmain();\n",
  html: '<!-- HTML/CSS/React not supported in active battles -->',
};

type ConsoleTab = 'output' | 'error' | 'input' | 'tests';

export default function BattleArenaClient({
  battle: initialBattle,
  problems = [],
  participants: initialParticipants = [],
  initialTestCases = [],
  currentUser,
  isInstructor,
}: {
  battle: any;
  problems: any[];
  participants: any[];
  initialTestCases: any[];
  currentUser: any;
  isInstructor: boolean;
}) {
  const [battle, setBattle] = useState(() => hydrateBattleConfig(initialBattle));
  const [participants, setParticipants] = useState(initialParticipants);
  const [activeProblemIdx, setActiveProblemIdx] = useState<number>(() => {
    if (typeof window !== 'undefined' && problems.length > 0) {
      const urlIdx = Number(new URLSearchParams(window.location.search).get('problem'));
      if (Number.isInteger(urlIdx) && urlIdx >= 0 && urlIdx < problems.length) {
        return urlIdx;
      }
      const saved = Number(window.sessionStorage.getItem(`bce:battle-prob:${initialBattle?.id}`));
      if (Number.isInteger(saved) && saved >= 0 && saved < problems.length) {
        return saved;
      }
    }
    return 0;
  });
  const [hostArenaView, setHostArenaView] = useState<'host' | 'participant'>('host');
  const [activeTab, setActiveTab] = useState<'arena' | 'leaderboard' | 'submissions' | 'analytics'>('arena');
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('output');

  const [language, setLanguage] = useState<CodeLanguage>('cpp17');
  const [code, setCode] = useState('');
  const [stdin, setStdin] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false); // Default fullscreen mode in battle off
  const [activeRightTab, setActiveRightTab] = useState<'split' | 'editor' | 'results'>('split');
  const [editorWidthPct, setEditorWidthPct] = useState<number>(52);
  const [isResizingVertical, setIsResizingVertical] = useState<boolean>(false);
  const [consoleVsStdinSplit, setConsoleVsStdinSplit] = useState<number>(64);
  const [isResizingConsoleVsStdin, setIsResizingConsoleVsStdin] = useState<boolean>(false);
  const workspaceBodyRef = useRef<HTMLDivElement | null>(null);
  const consoleParentContainerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<any>(null);
  const editorWidthPctRef = useRef(editorWidthPct);
  const consoleVsStdinSplitRef = useRef(consoleVsStdinSplit);
  const draftMemoryCacheRef = useRef<Map<string, string>>(new Map());
  const switchSeqRef = useRef<number>(0);

  useEffect(() => {
    editorWidthPctRef.current = editorWidthPct;
  }, [editorWidthPct]);

  useEffect(() => {
    consoleVsStdinSplitRef.current = consoleVsStdinSplit;
  }, [consoleVsStdinSplit]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedWidth = parseFloat(window.localStorage.getItem('bce:battle-editor-parallel-width') || '');
    if (!Number.isNaN(savedWidth) && savedWidth >= 25 && savedWidth <= 75) {
      setEditorWidthPct(savedWidth);
    }
    const savedConsoleSplit = parseFloat(window.localStorage.getItem('bce:battle-console-stdin-split') || '');
    if (!Number.isNaN(savedConsoleSplit) && savedConsoleSplit >= 30 && savedConsoleSplit <= 80) {
      setConsoleVsStdinSplit(savedConsoleSplit);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || (!isResizingVertical && !isResizingConsoleVsStdin)) return;
    let rafId: number | null = null;
    const onMove = (e: MouseEvent) => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (isResizingVertical && workspaceBodyRef.current) {
          const rect = workspaceBodyRef.current.getBoundingClientRect();
          if (rect.width > 0) {
            const pct = ((e.clientX - rect.left) / rect.width) * 100;
            if (pct >= 25 && pct <= 75) {
              setEditorWidthPct(pct);
              editorRef.current?.layout?.();
            }
          }
        }
        if (isResizingConsoleVsStdin && consoleParentContainerRef.current) {
          const rect = consoleParentContainerRef.current.getBoundingClientRect();
          if (rect.height > 0) {
            const pct = ((e.clientY - rect.top) / rect.height) * 100;
            if (pct >= 30 && pct <= 80) {
              setConsoleVsStdinSplit(pct);
            }
          }
        }
      });
    };
    const onUp = () => {
      if (isResizingVertical) {
        setIsResizingVertical(false);
        window.localStorage.setItem('bce:battle-editor-parallel-width', editorWidthPctRef.current.toFixed(2));
        editorRef.current?.layout?.();
      }
      if (isResizingConsoleVsStdin) {
        setIsResizingConsoleVsStdin(false);
        window.localStorage.setItem('bce:battle-console-stdin-split', consoleVsStdinSplitRef.current.toFixed(2));
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isResizingVertical, isResizingConsoleVsStdin]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const frame = window.requestAnimationFrame(() => {
      editorRef.current?.layout?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeRightTab, isFullscreen, activeProblemIdx]);

  // Editor save states
  const [saveStatus, setSaveStatus] = useState<'Saved' | 'Saving...' | 'Unsaved changes' | 'Save failed'>('Saved');
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const backupTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSavedCodeRef = useRef<string>('');
  const lastSavedProblemIdRef = useRef<string>('');
  const lastSavedLangRef = useRef<string>('');
  const lastSavedTimeRef = useRef<number>(0);
  const versionTrackerRef = useRef(new VersionTracker());
  const codeRef = useRef<string>('');
  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  // Navigation, Leave & Anti-cheat states
  const router = useRouter();
  const [cheatWarning, setCheatWarning] = useState<string | null>(null);
  const [isScreenHidden, setIsScreenHidden] = useState(false);
  const [hasLeftBattle, setHasLeftBattle] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const hasLeftBattleRef = useRef(false);
  const leaveInFlightRef = useRef(false);
  const syncSeqGuardRef = useRef(createLatestRequestGuard());
  const hasTriggeredExpiryRef = useRef(false);
  const warningClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const violationDeduperRef = useRef(createViolationBurstDeduper(2000));
  const suppressFocusViolationUntilRef = useRef<number>(0);

  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [runResult, setRunResult] = useState<NormalizedExecutionResult | null>(null);
  const [lastSubmission, setLastSubmission] = useState<any | null>(null);

  const [mySubmissions, setMySubmissions] = useState<any[]>([]);
  const [mcqSelections, setMcqSelections] = useState<Record<string, number[]>>({});
  const [leaderboardPage, setLeaderboardPage] = useState(1);
  const [showEndModal, setShowEndModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showDownloadDropdown, setShowDownloadDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDownloadDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  // Synchronized Clock & Virtual Practice States
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [isVirtualPractice, setIsVirtualPractice] = useState(false);
  const [virtualStartTime, setVirtualStartTime] = useState<string | null>(null);

  const [dismissCompletedBanner, setDismissCompletedBanner] = useState(false);
  const [issuedCert, setIssuedCert] = useState<any | null>(null);
  const [certError, setCertError] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [siteOrigin, setSiteOrigin] = useState('https://debuggerzz.in');
  const [leaderboardCelebrateTick, setLeaderboardCelebrateTick] = useState(0);
  const celebratedLeaderboardVisitRef = useRef(false);
  const lastFocusViolationRef = useRef<number>(0);

  useEffect(() => {
    setIsMounted(true);
    if (typeof window !== 'undefined' && window.location?.origin) {
      setSiteOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'leaderboard') {
      celebratedLeaderboardVisitRef.current = false;
      return;
    }
    const isFinalReady = battle.status === 'COMPLETED';
    if (isFinalReady && participants.length > 0 && !celebratedLeaderboardVisitRef.current) {
      celebratedLeaderboardVisitRef.current = true;
      setLeaderboardCelebrateTick((t) => t + 1);
    }
  }, [activeTab, participants.length, battle.status]);
  const myParticipant = participants.find(p => (p.student_id || p.profiles?.id) === currentUser?.id);
  const signatoryDefaults = resolveBattleSignatoryDefaults(battle, battle?.profiles || null);
  const studentName =
    issuedCert?.profiles?.name ||
    myParticipant?.profiles?.full_name ||
    currentUser?.name ||
    currentUser?.user_metadata?.name ||
    'BCE Star Programmer';
  const organizerName = issuedCert?.company_name || signatoryDefaults.organizerName || 'Debuggerzz Code Arena';
  const organizerLogo = issuedCert?.organizer_logo || signatoryDefaults.organizerLogo || null;
  const safeOrganizerLogoPreview = normalizeCertificateImageHref(organizerLogo);

  const ensureIssuedCertificate = async (): Promise<any | null> => {
    if (issuedCert?.certificate_code) return issuedCert;
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/certificate`, { method: 'POST' });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setIssuedCert(json.data);
        setCertError(null);
        return json.data;
      }
      setCertError(json.error || 'Certificate is restricted to eligible participants.');
    } catch (e: any) {
      setCertError(e?.message || 'Failed to verify certificate eligibility.');
    }
    return null;
  };

  const currentProblem = problems[activeProblemIdx];
  const currentMcq = currentProblem ? parseMcqProblem(currentProblem) : null;
  const isHost = isExactBattleCreator(battle, currentUser?.id) || Boolean(isInstructor && battle.is_host_admin);
  const hydratedConfig = hydrateBattleConfig(battle);
  const antiCheat = hydratedConfig.anti_cheat_config;
  const canHostEnterParticipantArena = Boolean(isHost && hydratedConfig.host_mode === 'PARTICIPANT' && myParticipant);
  const canHostOpenPublicView = canHostEnterParticipantArena || battle.status === 'COMPLETED';
  const isHostDashboardMounted = Boolean(
    isHost &&
      battle.status !== 'LOBBY' &&
      battle.status !== 'DRAFT' &&
      battle.status !== 'SCHEDULED' &&
      (!canHostOpenPublicView || hostArenaView === 'host')
  );
  const isAiLockSubject =
    isActiveParticipatingBattleStatus(battle.status) &&
    !isVirtualPractice &&
    !hasLeftBattle &&
    (!isHost || (hydratedConfig.host_mode === 'PARTICIPANT' && Boolean(myParticipant)));
  const isParticipatingLive =
    battle.status === 'LIVE' &&
    !isVirtualPractice &&
    !hasLeftBattle &&
    (!isHost || (hydratedConfig.host_mode === 'PARTICIPANT' && Boolean(myParticipant)));

  const myAntiCheatSummary = deriveParticipantAntiCheatStatus({
    participant: myParticipant,
    config: antiCheat,
  });

  // Keep active problem selection intact across mobile reloads & viewport switches
  useEffect(() => {
    if (typeof window === 'undefined' || problems.length === 0) return;
    if (activeProblemIdx < 0 || activeProblemIdx >= problems.length) {
      setActiveProblemIdx(0);
      return;
    }
    try {
      window.sessionStorage.setItem(`bce:battle-prob:${battle.id}`, String(activeProblemIdx));
      const url = new URL(window.location.href);
      url.searchParams.set('problem', String(activeProblemIdx));
      window.history.replaceState(null, '', url.toString());
    } catch {
      // Ignore storage/history restrictions
    }
  }, [activeProblemIdx, battle.id, problems.length]);

  useEffect(() => {
    return () => {
      syncSeqGuardRef.current.invalidateAll();
      if (warningClearTimerRef.current) {
        clearTimeout(warningClearTimerRef.current);
      }
    };
  }, []);

  // BUG 3: Broadcast live competitive AI lock across Navbar, SmartAgentDrawer, and ProblemStatementRenderer (both LIVE & FINALIZING)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const shouldLockAi = Boolean(isAiLockSubject && antiCheat.disable_ai_assistant !== false);
    document.documentElement.dataset.battleAiLocked = shouldLockAi ? '1' : '0';
    window.dispatchEvent(
      new CustomEvent('bce:battle-ai-lock', {
        detail: { locked: shouldLockAi, battleId: battle.id },
      })
    );
    return () => {
      document.documentElement.dataset.battleAiLocked = '0';
      window.dispatchEvent(
        new CustomEvent('bce:battle-ai-lock', {
          detail: { locked: false, battleId: battle.id },
        })
      );
    };
  }, [isAiLockSubject, antiCheat.disable_ai_assistant, battle.id]);

  // Trigger anti-cheat activity reporter + timed UI warning per creator settings with deduplication
  const reportAntiCheatViolation = async (
    eventType: 'paste' | 'tab_switch' | 'focus_loss' | 'fullscreen_exit' | 'devtools',
    detail: string,
    warningText: string
  ) => {
    if (!isParticipatingLive || !antiCheat.anti_cheat_enabled || hasLeftBattleRef.current) return;

    const canonical = mapAntiCheatEventType(eventType);
    if (!canonical || !isAntiCheatEventEnabledForConfig(canonical, antiCheat)) return;

    if ((canonical === 'FOCUS_LOSS' || canonical === 'TAB_SWITCH') && Date.now() < suppressFocusViolationUntilRef.current) {
      return;
    }

    const eventId = `${canonical}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const dedupe = violationDeduperRef.current.shouldRecord({ eventType: canonical, eventId });
    if (!dedupe.allowed) return;

    if (antiCheat.enable_warnings && !myAntiCheatSummary.isFlagged) {
      setCheatWarning(warningText);
      if (warningClearTimerRef.current) {
        clearTimeout(warningClearTimerRef.current);
      }
      warningClearTimerRef.current = setTimeout(() => {
        setCheatWarning((prev) => (prev === warningText ? null : prev));
      }, 4500);
    }

    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/report-activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType, detail, eventId }),
      });
      if (res.ok && !hasLeftBattleRef.current) {
        const json = await res.json();
        const serverData = json?.data;
        if (serverData && currentUser?.id) {
          setParticipants((prev) =>
            prev.map((p) =>
              (p.student_id || p.profiles?.id) === currentUser.id
                ? {
                    ...p,
                    is_flagged: Boolean(serverData.is_flagged),
                    suspicious_paste_count: serverData.suspicious_paste_count ?? p.suspicious_paste_count,
                    tab_switch_count: serverData.tab_switch_count ?? p.tab_switch_count,
                    focus_loss_count: serverData.focus_loss_count ?? p.focus_loss_count,
                    devtools_count: serverData.devtools_count ?? p.devtools_count,
                    suspicious_log: serverData.suspicious_log ?? p.suspicious_log,
                  }
                : p
            )
          );
          if (serverData.is_flagged) {
            if (warningClearTimerRef.current) {
              clearTimeout(warningClearTimerRef.current);
              warningClearTimerRef.current = null;
            }
            setCheatWarning('Your battle participation has been flagged due to multiple anti-cheat policy violations.');
          }
        }
      }
    } catch {
      // Non-blocking telemetry
    }
  };

  // Wire tab switch, window focus loss, fullscreen exit, and devtools/screenshot listeners
  useEffect(() => {
    if (!isParticipatingLive || !antiCheat.anti_cheat_enabled) return;

    const handleVisibilityChange = () => {
      if (document.hidden && antiCheat.track_tab_switches) {
        void reportAntiCheatViolation(
          'tab_switch',
          'Browser tab switched or minimized',
          'Warning: Tab switch detected and logged for host review.'
        );
      }
    };

    const handleWindowBlur = () => {
      if (!antiCheat.track_tab_switches || document.hidden) return;
      const now = Date.now();
      if (now - lastFocusViolationRef.current < 2500) return;
      lastFocusViolationRef.current = now;
      void reportAntiCheatViolation(
        'focus_loss',
        'Window focus left battle workspace',
        'Warning: Window focus loss detected and logged.'
      );
    };

    const handleFullscreenChange = () => {
      const fsActive = Boolean(document.fullscreenElement);
      setIsFullscreen(fsActive);
      if (antiCheat.fullscreen_required && !fsActive) {
        void reportAntiCheatViolation(
          'fullscreen_exit',
          'Exited fullscreen mode during live contest',
          'Warning: Fullscreen mode exited. Please return to fullscreen.'
        );
      }
    };

    const handleRestrictedKeys = (e: KeyboardEvent) => {
      const key = e.key?.toLowerCase();
      const isDevToolsShortcut =
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
        (e.metaKey && e.altKey && ['i', 'j'].includes(key));

      if (isDevToolsShortcut) {
        e.preventDefault();
        void reportAntiCheatViolation(
          'devtools',
          `Restricted shortcut (${e.key}) pressed`,
          'Warning: Developer tools shortcut blocked and logged.'
        );
      } else if (e.key === 'PrintScreen') {
        setIsScreenHidden(true);
        setTimeout(() => setIsScreenHidden(false), 1600);
        void reportAntiCheatViolation(
          'focus_loss',
          'Screenshot key detected',
          'Warning: Screen capture attempt detected.'
        );
      }
    };

    const handleExternalPasteBlocked = () => {
      void reportAntiCheatViolation(
        'paste',
        'External clipboard paste blocked in workspace',
        'Warning: External paste blocked during active battle.'
      );
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleRestrictedKeys, true);
    window.addEventListener('bce:battle-paste-blocked', handleExternalPasteBlocked);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleRestrictedKeys, true);
      window.removeEventListener('bce:battle-paste-blocked', handleExternalPasteBlocked);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isParticipatingLive,
    antiCheat.anti_cheat_enabled,
    antiCheat.track_tab_switches,
    antiCheat.fullscreen_required,
    antiCheat.enable_warnings,
    battle.id,
  ]);

  const toggleWorkspaceFullscreen = async () => {
    try {
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
        return;
      }
      if (typeof document !== 'undefined' && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
        return;
      }
    } catch {
      // Fallback to CSS overlay maximize when native fullscreen is blocked on mobile/WebView
    }
    setIsFullscreen((prev) => !prev);
  };

  const syncBattleState = useCallback(async () => {
    if (hasLeftBattleRef.current) return;
    const seq = syncSeqGuardRef.current.nextSeq();
    try {
      const uid = currentUser?.id;
      const uname = currentUser?.name;
      const res = await fetch(`/api/coding/battles/${battle.id}?light=1`, { cache: 'no-store' });
      if (!res.ok || hasLeftBattleRef.current || !syncSeqGuardRef.current.isCurrent(seq)) return;
      const json = await res.json();
      if (hasLeftBattleRef.current || !syncSeqGuardRef.current.isCurrent(seq)) return;
      if (json.success && json.data) {
        const nextBattle = hydrateBattleConfig(json.data);
        setBattle((prev: any) => {
          const merged = mergeMonotonicBattleState(prev, nextBattle, json.server_now);
          if (merged.battle.status === 'LIVE' && merged.battle.end_time) {
            const endMs = new Date(merged.battle.end_time).getTime();
            const nowMs = json.server_now ? new Date(json.server_now).getTime() : Date.now();
            if (Number.isFinite(endMs) && Number.isFinite(nowMs) && endMs > nowMs + 2000) {
              hasTriggeredExpiryRef.current = false;
            }
          }
          return merged.changed ? merged.battle : prev;
        });
        if (json.server_now && nextBattle.status !== 'COMPLETED' && nextBattle.status !== 'CANCELLED') {
          setServerNow(json.server_now);
        }
        const ownPart = json.my_participant;
        if (ownPart && ownPart.student_id && ownPart.student_id === uid && !hasLeftBattleRef.current) {
          setParticipants((prev) => {
            const existing = prev.find((p) => (p.student_id || p.profiles?.id) === ownPart.student_id);
            if (!existing) {
              return [...prev, { ...ownPart, profiles: { id: ownPart.student_id, full_name: uname || 'You' } }];
            }
            const unchanged =
              existing.score === ownPart.score &&
              existing.solved_count === ownPart.solved_count &&
              existing.penalty_minutes === ownPart.penalty_minutes &&
              existing.attempts_count === ownPart.attempts_count &&
              existing.finished_at === ownPart.finished_at &&
              Boolean(existing.is_flagged) === Boolean(ownPart.is_flagged) &&
              (existing.tab_switch_count ?? 0) === (ownPart.tab_switch_count ?? 0) &&
              (existing.focus_loss_count ?? 0) === (ownPart.focus_loss_count ?? 0) &&
              (existing.suspicious_paste_count ?? 0) === (ownPart.suspicious_paste_count ?? 0) &&
              (existing.devtools_count ?? 0) === (ownPart.devtools_count ?? 0);
            if (unchanged) return prev;
            return prev.map((p) =>
              (p.student_id || p.profiles?.id) === ownPart.student_id ? { ...p, ...ownPart } : p
            );
          });
        }
      }
    } catch (err) {
      if (syncSeqGuardRef.current.isCurrent(seq)) {
        console.error('Failed to sync battle state:', err);
      }
    }
  }, [battle.id, currentUser]);

  const handleLeaveConfirmed = async () => {
    if (leaveInFlightRef.current || isLeaving) return;
    leaveInFlightRef.current = true;
    suppressFocusViolationUntilRef.current = Date.now() + 5000;
    setIsLeaving(true);
    setLeaveError(null);

    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/leave`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error?.message || 'Unable to leave battle right now.');
      }

      hasLeftBattleRef.current = true;
      syncSeqGuardRef.current.invalidateAll();
      setHasLeftBattle(true);
      setShowLeaveConfirm(false);
      setCheatWarning(null);
      setParticipants((prev) => prev.filter((p) => (p.student_id || p.profiles?.id) !== currentUser?.id));

      if (typeof document !== 'undefined') {
        document.documentElement.dataset.battleAiLocked = '0';
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bce:battle-ai-lock', { detail: { locked: false, battleId: battle.id } }));
      }
      router.replace('/code-arena');
    } catch (err: any) {
      setLeaveError(err?.message || 'Network failure while leaving battle. Please try again.');
      setIsLeaving(false);
      leaveInFlightRef.current = false;
    }
  };

  const loadAuthorizedLeaderboard = useCallback(async () => {
    if (battle.status !== 'COMPLETED' && !isHost) {
      return;
    }
    try {
      const res = await fetch(`/api/coding/battles/${battle.id}/leaderboard`, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.participants) {
          setParticipants(json.participants);
        }
      }
    } catch (err) {
      console.error('Leaderboard reload fail:', err);
    }
  }, [battle.id, battle.status, isHost]);

  const loadOwnSubmissions = useCallback(async () => {
    try {
      const res = await fetch(`/api/coding/submissions?battleId=${battle.id}&mine=1`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setMySubmissions(data.data || []);
      }
    } catch (e) {
      console.error('Failed to load submissions history', e);
    }
  }, [battle.id]);

  // Independent Supabase Realtime subscription (falls back gracefully to periodic sync on error/disconnect)
  const arenaRealtimeStatus = useBattleArenaRealtime({
    battleId: isHostDashboardMounted || hasLeftBattle ? null : battle.id,
    currentUserId: currentUser?.id || null,
    battleStatus: battle.status,
    isHost,
    onBattleStateChange: () => {
      if (!hasLeftBattleRef.current) void syncBattleState();
    },
    onOwnSubmissionChange: () => {
      if (!hasLeftBattleRef.current) {
        void loadOwnSubmissions();
        void syncBattleState();
      }
    },
    onStandingsUnlocked: () => {
      if (!hasLeftBattleRef.current) void loadAuthorizedLeaderboard();
    },
  });
  const arenaFallbackPollMs = resolveRealtimeFallbackPollMs(arenaRealtimeStatus, 'arena');

  // 1. Lightweight reconciliation poll (stops once COMPLETED/CANCELLED/left; slowed down when Realtime is active)
  useEffect(() => {
    if (isHostDashboardMounted || hasLeftBattle) {
      return;
    }
    void syncBattleState();
    if (battle.status === 'COMPLETED' || battle.status === 'CANCELLED') {
      return;
    }
    const interval = setInterval(() => {
      if (!hasLeftBattleRef.current) {
        void syncBattleState();
      }
    }, arenaFallbackPollMs);
    return () => clearInterval(interval);
  }, [syncBattleState, battle.status, arenaFallbackPollMs, isHostDashboardMounted, hasLeftBattle]);

  // 2. Fetch authorized Final Leaderboard once COMPLETED (never pulls hidden peer standings during active contest)
  useEffect(() => {
    if (isHostDashboardMounted) {
      return;
    }
    if (battle.status === 'COMPLETED') {
      void loadAuthorizedLeaderboard();
    }
  }, [battle.status, loadAuthorizedLeaderboard, isHostDashboardMounted]);

  // 3. Fetch student's OWN submission history on load (`mine=1` prevents host/peer cross-contamination)
  useEffect(() => {
    void loadOwnSubmissions();
  }, [loadOwnSubmissions]);

  // Trigger certificate issuance check only once battle is COMPLETED and student has solved >= 1 problem without disqualification
  useEffect(() => {
    if (battle.status !== 'COMPLETED' || !myParticipant || myParticipant.is_flagged || issuedCert?.certificate_code) {
      return;
    }
    const solvedAny = mySubmissions.some(
      (s) => s.battle_id === battle.id && s.status === 'ACCEPTED'
    );
    if (solvedAny) {
      void ensureIssuedCertificate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battle.status, battle.id, myParticipant?.student_id, myParticipant?.is_flagged, mySubmissions.length]);

  const downloadPNG = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can download a battle certificate.');
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
    const cleanTitle = (battle.title || 'Battle').replace(/\s+/g, '_');
    await downloadSvgAsImage('battle-certificate-svg-arena', {
      filename: `${cleanTitle}_SDE_Certificate`,
      format: 'png',
      width: 1800,
      height: 1200,
    });
  };

  const downloadJPG = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can download a battle certificate.');
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
    const cleanTitle = (battle.title || 'Battle').replace(/\s+/g, '_');
    await downloadSvgAsImage('battle-certificate-svg-arena', {
      filename: `${cleanTitle}_SDE_Certificate`,
      format: 'jpeg',
      width: 1800,
      height: 1200,
    });
  };

  const downloadCertificate = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can download a battle certificate.');
      return;
    }
    await new Promise((r) => setTimeout(r, 60));
    const cleanTitle = (battle.title || 'Battle').replace(/\s+/g, '_');
    await downloadSvgAsVector('battle-certificate-svg-arena', `${cleanTitle}_BCE_Certificate`);
  };

  const shareToStatus = async () => {
    const cert = await ensureIssuedCertificate();
    if (!cert?.certificate_code) {
      alert(certError || 'Only eligible registered participants can share a battle certificate.');
      return;
    }
    await downloadPNG();
    const statusCaption = `🔥 Just completed "${battle.title}" SDE Battle on BCE Code Arena!\n🏆 Rank: #${userRank} | 🎯 Score: ${userScore} PTS\n✅ Solved: ${officialSolvedProblemIds.size}/${problems.length} Problems (${userAccuracy}% Accuracy)\n\n#Coding #BCECodeArena #Programmer #SDE`;
    
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${battle.title} SDE Battle Achievement`,
          text: statusCaption,
          url: window.location.origin + '/code-arena',
        });
      } catch (err) {
        navigator.clipboard.writeText(statusCaption);
        alert('Image downloaded! Status caption copied to clipboard. Share it on WhatsApp / Instagram Story! 🚀');
      }
    } else {
      navigator.clipboard.writeText(statusCaption);
      alert('Image downloaded! Status caption copied to clipboard. Share it on WhatsApp / Instagram Story! 🚀');
    }
  };



  // Helper to load or derive draft code partitioned by user + battle + problem + language
  const loadDraftOrStarter = async (problem: any, lang: CodeLanguage) => {
    if (!problem) return starters[lang];
    const uid = currentUser?.id || 'guest';
    const storageProbId = `${battle.id}:${problem.id}`;
    const workspaceId = `battle:${battle.id}`;
    
    let initialCode = problem.starterCode?.[lang] || problem.starter_code?.[lang] || starters[lang];
    let lastSavedTime = 0;

    const draft = await getDraft(uid, storageProbId, lang);
    if (draft) {
      initialCode = draft.code;
      lastSavedTime = draft.updatedAt || 0;
    }

    if (typeof window !== 'undefined') {
      const backupKey = buildBackupKey(uid, workspaceId, problem.id, lang);

      // Restore backup if newer than confirmed storage timestamp
      const restored = restoreBackupIfNewer(uid, workspaceId, problem.id, lang, lastSavedTime, backupKey);
      if (restored) {
        initialCode = restored;
        await saveDraft(uid, storageProbId, lang, restored);
      }
    }

    return initialCode;
  };

  // Load initial code draft on mount for restored problem index
  useEffect(() => {
    async function initCode() {
      const targetProblem = problems?.[activeProblemIdx] || problems?.[0];
      if (targetProblem && !parseMcqProblem(targetProblem)) {
        const cacheKey = `${targetProblem.id}:${language}`;
        const optimisticStarter =
          draftMemoryCacheRef.current.get(cacheKey) ||
          targetProblem.starterCode?.[language] ||
          targetProblem.starter_code?.[language] ||
          starters[language];
        setCode(optimisticStarter);
        const initialCode = await loadDraftOrStarter(targetProblem, language);
        draftMemoryCacheRef.current.set(cacheKey, initialCode);
        setCode(initialCode);
        lastSavedCodeRef.current = initialCode;
        lastSavedProblemIdRef.current = targetProblem.id;
        lastSavedLangRef.current = language;
        setSaveStatus('Saved');
      }
    }
    initCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problems, currentUser]);

  const saveCode = async (newCode: string, probId: string, lang: CodeLanguage) => {
    if (
      newCode === lastSavedCodeRef.current &&
      probId === lastSavedProblemIdRef.current &&
      lang === lastSavedLangRef.current
    ) {
      setSaveStatus('Saved');
      return;
    }

    const version = versionTrackerRef.current.next();
    setSaveStatus('Saving...');
    const uid = currentUser?.id || 'guest';
    const storageProbId = `${battle.id}:${probId}`;
    const workspaceId = `battle:${battle.id}`;

    try {
      await saveDraft(uid, storageProbId, lang, newCode);

      // Stale Save Protection: Ignore out-of-order response if newer edit has occurred
      if (!versionTrackerRef.current.isLatest(version)) return;

      lastSavedCodeRef.current = newCode;
      lastSavedProblemIdRef.current = probId;
      lastSavedLangRef.current = lang;
      lastSavedTimeRef.current = Date.now();
      
      const backupKey = buildBackupKey(uid, workspaceId, probId, lang);
      clearLocalStorageBackup(backupKey);
      
      setSaveStatus('Saved');
    } catch (e) {
      console.error('Failed to save battle code draft:', e);
      if (versionTrackerRef.current.isLatest(version)) {
        setSaveStatus('Save failed');
      }
    }
  };

  // Initialize code when problem or language changes (instant optimistic UI switch)
  const handleSelectProblem = async (idx: number) => {
    if (idx === activeProblemIdx) return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const uid = currentUser?.id || 'guest';
    if (
      currentProblem &&
      !parseMcqProblem(currentProblem) &&
      (codeRef.current !== lastSavedCodeRef.current || currentProblem.id !== lastSavedProblemIdRef.current)
    ) {
      draftMemoryCacheRef.current.set(`${currentProblem.id}:${language}`, codeRef.current);
      void saveDraft(uid, `${battle.id}:${currentProblem.id}`, language, codeRef.current);
      const backupKey = buildBackupKey(uid, `battle:${battle.id}`, currentProblem.id, language);
      clearLocalStorageBackup(backupKey);
    }

    const seq = ++switchSeqRef.current;
    setRunResult(null);
    setLastSubmission(null);
    setActiveProblemIdx(idx);
    const prob = problems[idx];
    if (prob && !parseMcqProblem(prob)) {
      const cacheKey = `${prob.id}:${language}`;
      const optimisticCode =
        draftMemoryCacheRef.current.get(cacheKey) ??
        prob.starterCode?.[language] ??
        prob.starter_code?.[language] ??
        starters[language];
      setCode(optimisticCode);
      codeRef.current = optimisticCode;
      lastSavedCodeRef.current = optimisticCode;
      lastSavedProblemIdRef.current = prob.id;
      lastSavedLangRef.current = language;
      setSaveStatus('Saved');

      const loadedCode = await loadDraftOrStarter(prob, language);
      draftMemoryCacheRef.current.set(cacheKey, loadedCode);
      if (switchSeqRef.current !== seq) return;
      if (codeRef.current === optimisticCode) {
        setCode(loadedCode);
        codeRef.current = loadedCode;
      }
      lastSavedCodeRef.current = loadedCode;
      lastSavedProblemIdRef.current = prob.id;
      lastSavedLangRef.current = language;
      setSaveStatus('Saved');
    }
  };

  const handleSelectLanguage = async (lang: CodeLanguage) => {
    if (lang === language) return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const uid = currentUser?.id || 'guest';
    if (
      currentProblem &&
      (codeRef.current !== lastSavedCodeRef.current || language !== lastSavedLangRef.current)
    ) {
      draftMemoryCacheRef.current.set(`${currentProblem.id}:${language}`, codeRef.current);
      void saveDraft(uid, `${battle.id}:${currentProblem.id}`, language, codeRef.current);
      const backupKey = buildBackupKey(uid, `battle:${battle.id}`, currentProblem.id, language);
      clearLocalStorageBackup(backupKey);
    }

    const seq = ++switchSeqRef.current;
    setLanguage(lang);
    if (currentProblem) {
      const cacheKey = `${currentProblem.id}:${lang}`;
      const optimisticCode =
        draftMemoryCacheRef.current.get(cacheKey) ??
        currentProblem.starterCode?.[lang] ??
        currentProblem.starter_code?.[lang] ??
        starters[lang];
      setCode(optimisticCode);
      codeRef.current = optimisticCode;
      lastSavedCodeRef.current = optimisticCode;
      lastSavedProblemIdRef.current = currentProblem.id;
      lastSavedLangRef.current = lang;
      setSaveStatus('Saved');

      const loadedCode = await loadDraftOrStarter(currentProblem, lang);
      draftMemoryCacheRef.current.set(cacheKey, loadedCode);
      if (switchSeqRef.current !== seq) return;
      if (codeRef.current === optimisticCode) {
        setCode(loadedCode);
        codeRef.current = loadedCode;
      }
      lastSavedCodeRef.current = loadedCode;
      lastSavedProblemIdRef.current = currentProblem.id;
      lastSavedLangRef.current = lang;
      setSaveStatus('Saved');
    }
  };

  const handleCodeChange = (newVal: string) => {
    if (currentProblem) {
      draftMemoryCacheRef.current.set(`${currentProblem.id}:${language}`, newVal);
    }
    setCode(newVal);
    
    if (
      currentProblem &&
      newVal === lastSavedCodeRef.current &&
      currentProblem.id === lastSavedProblemIdRef.current &&
      language === lastSavedLangRef.current
    ) {
      setSaveStatus('Saved');
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      const uid = currentUser?.id || 'guest';
      const backupKey = buildBackupKey(uid, `battle:${battle.id}`, currentProblem.id, language);
      clearLocalStorageBackup(backupKey);
      return;
    }

    setSaveStatus('Unsaved changes');

    // Debounced 100ms lightweight backup to localStorage
    if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);
    backupTimeoutRef.current = setTimeout(() => {
      if (currentProblem) {
        const uid = currentUser?.id || 'guest';
        const backupKey = buildBackupKey(uid, `battle:${battle.id}`, currentProblem.id, language);
        saveLocalStorageBackup(backupKey, {
          userId: uid,
          workspaceId: `battle:${battle.id}`,
          targetId: currentProblem.id,
          language,
          content: newVal,
          timestamp: Date.now()
        });
      }
    }, 100);

    // Debounced 1500ms storage save
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      if (currentProblem) {
        saveCode(newVal, currentProblem.id, language);
      }
    }, 1500);
  };

  const handleManualSave = async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    if (currentProblem) {
      await saveCode(codeRef.current, currentProblem.id, language);
    }
  };

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (codeRef.current !== lastSavedCodeRef.current) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes. Are you sure you want to leave?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (backupTimeoutRef.current) clearTimeout(backupTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const handleSaveKeyDown = (e: KeyboardEvent) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
      }
    };
    window.addEventListener('keydown', handleSaveKeyDown);
    return () => window.removeEventListener('keydown', handleSaveKeyDown);
  }, []);

  const resetCode = () => {
    if (confirm(`Reset code editor to starter template for ${language}?`)) {
      if (currentProblem) {
        const starter = currentProblem.starterCode?.[language] || currentProblem.starter_code?.[language] || starters[language];
        setCode(starter);
        if (saveTimeoutRef.current) {
          clearTimeout(saveTimeoutRef.current);
          saveTimeoutRef.current = null;
        }
        saveCode(starter, currentProblem.id, language);
      }
    }
  };

  // Partition submissions
  const officialSubmissions = mySubmissions.filter((s) => s.battle_id === battle.id);
  const virtualSubmissions = mySubmissions.filter((s) => !s.battle_id && problems.some((p) => p.id === s.problem_id));

  // Determine solved problem IDs for current student
  const solvedProblemIds = new Set(
    (isVirtualPractice ? mySubmissions : officialSubmissions)
      .filter((s) => s.status === 'ACCEPTED')
      .map((s) => s.problem_id)
  );

  const officialSolvedProblemIds = new Set(
    officialSubmissions.filter((s) => s.status === 'ACCEPTED').map((s) => s.problem_id)
  );

  // Ranked participants with deterministic tiebreak (points or ICPC)
  const rankedParticipants = sortBattleParticipants(
    participants,
    battle?.start_time || null,
    hydratedConfig.scoring_mode,
    {
      excludeCreatorId: battle?.created_by || null,
      excludeFlagged: true,
    }
  );

  // User performance statistics (only computed when joined participant exists)
  const myRankedEntry = rankedParticipants.find((p) => (p.student_id || p.profiles?.id) === currentUser?.id);
  const userRank = myRankedEntry?.rank ?? null;
  const userScore = myRankedEntry?.score || 0;
  const userAccuracy = officialSubmissions.length > 0 ? Math.round((officialSubmissions.filter((s) => s.status === 'ACCEPTED').length / officialSubmissions.length) * 100) : 0;


  // Virtual active countdown configurations
  const activeEndTime = isVirtualPractice
    ? (virtualStartTime ? new Date(new Date(virtualStartTime).getTime() + battle.duration_minutes * 60 * 1000).toISOString() : null)
    : battle.end_time;

  // Render Lobby if battle status is LOBBY, DRAFT, or SCHEDULED
  if (battle.status === 'LOBBY' || battle.status === 'DRAFT' || battle.status === 'SCHEDULED') {
    return (
      <BattleLobby
        battle={battle}
        problemsCount={problems.length}
        participants={participants}
        currentUser={currentUser}
        isHost={isHost}
        onBattleStarted={(updatedBattle) => {
          const next = hydrateBattleConfig(updatedBattle);
          hasTriggeredExpiryRef.current = false;
          setBattle((prev: any) => mergeMonotonicBattleState(prev, next).battle);
        }}
        onParticipantJoined={(joinedRow) => {
          setParticipants((prev) => {
            if (prev.some((p) => (p.student_id || p.profiles?.id) === joinedRow.student_id)) {
              return prev;
            }
            return [
              ...prev,
              { ...joinedRow, profiles: { id: joinedRow.student_id, full_name: currentUser?.name || 'You' } },
            ];
          });
        }}
        onBattleLeft={() => {
          hasLeftBattleRef.current = true;
          syncSeqGuardRef.current.invalidateAll();
          setHasLeftBattle(true);
          router.replace('/code-arena');
        }}
      />
    );
  }

  // PHASE 3: Host Management Dashboard when battle creator opens an active/finalizing/completed contest
  if (isHost && (!canHostOpenPublicView || hostArenaView === 'host')) {
    return (
      <BattleHostDashboard
        battle={battle}
        onBattleUpdated={(next) => {
          const hydrated = hydrateBattleConfig(next);
          setBattle((prev: any) => {
            const merged = mergeMonotonicBattleState(prev, hydrated);
            return merged.changed ? merged.battle : prev;
          });
        }}
        canEnterParticipantArena={canHostEnterParticipantArena}
        onEnterParticipantArena={() => setHostArenaView('participant')}
        onViewFinalLeaderboard={() => {
          setHostArenaView('participant');
          setActiveTab('leaderboard');
        }}
      />
    );
  }

  // Run Code Handler
  const handleRunCode = async () => {
    setRunning(true);
    setRunResult(null);
    setLastSubmission(null);
    setActiveRightTab((prev) => (prev === 'editor' ? 'split' : prev));
 
    try {
      const res = await fetch('/api/coding/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, language, stdin }),
      });
 
      const data: NormalizedExecutionResult = await res.json();
      setRunResult(data);
 
      if (data.status === 'COMPILATION_ERROR' || data.status === 'RUNTIME_ERROR' || data.status === 'SYSTEM_ERROR') {
        setConsoleTab('error');
      } else {
        setConsoleTab('output');
      }
    } catch (err: any) {
      setRunResult({
        status: 'SYSTEM_ERROR',
        stdout: '',
        stderr: '',
        compileStdout: '',
        compileStderr: '',
        exitCode: null,
        signal: null,
        executionTimeMs: null,
        memoryUsedMb: null,
        message: 'Execution server temporarily unavailable. Please try again.',
      });
      setConsoleTab('error');
    } finally {
      setRunning(false);
    }
  };
 
  // Submit Code Handler
  const handleSubmitCode = async () => {
    if (!currentProblem) return;
    setSubmitting(true);
    setRunResult(null);
    setLastSubmission(null);
    setActiveRightTab((prev) => (prev === 'editor' ? 'split' : prev));

    try {
      const res = await fetch('/api/coding/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemId: currentProblem.id,
          battleId: battle.id,
          language,
          sourceCode: code,
          isVirtualPractice,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        const errMsg =
          typeof json.error === 'string'
            ? json.error
            : json.error?.message || 'Submission failed';
        setLastSubmission({ error: errMsg });
        setConsoleTab('error');
        return;
      }

      setLastSubmission(json.data);
      setConsoleTab('tests');

      // Refresh student's own submission history
      const subRes = await fetch(`/api/coding/submissions?battleId=${battle.id}&mine=1`);
      if (subRes.ok) {
        const subData = await subRes.json();
        setMySubmissions(subData.data || []);
      }

      // Sync participant's own live score/solved metrics immediately without pulling hidden peer standings
      if (!isVirtualPractice && json.data?.battle_score !== null && json.data?.battle_score !== undefined) {
        setParticipants((prev) =>
          prev.map((p) =>
            p.student_id === currentUser?.id
              ? {
                  ...p,
                  score: json.data.battle_score,
                  solved_count: json.data.battle_solved_count ?? p.solved_count,
                  penalty_minutes: json.data.battle_penalty_minutes ?? p.penalty_minutes,
                  finished_at: json.data.battle_finished_at ?? p.finished_at,
                }
              : p
          )
        );
      }
    } catch (e: any) {
      setLastSubmission({ error: 'Error submitting code: ' + e.message });
      setConsoleTab('error');
    } finally {
      setSubmitting(false);
    }
  };

  // Toggle MCQ selection per problem (single or multiple)
  const handleToggleMcqOption = (problemId: string, optionIdx: number, mode: 'single' | 'multiple') => {
    setMcqSelections((prev) => {
      const current = prev[problemId] || [];
      let next: number[];
      if (mode === 'single') {
        next = [optionIdx];
      } else {
        next = current.includes(optionIdx)
          ? current.filter((i) => i !== optionIdx)
          : [...current, optionIdx].sort((a, b) => a - b);
      }
      return { ...prev, [problemId]: next };
    });
  };

  // Submit MCQ Answer Handler
  const handleSubmitMcq = async () => {
    if (!currentProblem || !currentMcq) return;
    const selected = mcqSelections[currentProblem.id] || [];
    if (selected.length === 0) {
      setLastSubmission({ error: 'Please select at least one option before submitting.' });
      return;
    }

    setSubmitting(true);
    setRunResult(null);
    setLastSubmission(null);

    try {
      const res = await fetch('/api/coding/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          problemId: currentProblem.id,
          battleId: battle.id,
          language: getMcqLanguageForMode(currentMcq.selectionMode),
          sourceCode: JSON.stringify({ selectedIndices: selected }),
          isVirtualPractice,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setLastSubmission({ error: json.error?.message || json.error || 'Submission failed' });
        return;
      }

      setLastSubmission(json.data);

      const subRes = await fetch(`/api/coding/submissions?battleId=${battle.id}&mine=1`);
      if (subRes.ok) {
        const subData = await subRes.json();
        setMySubmissions(subData.data || []);
      }

      if (!isVirtualPractice && json.data?.battle_score !== null && json.data?.battle_score !== undefined) {
        setParticipants((prev) =>
          prev.map((p) =>
            p.student_id === currentUser?.id
              ? {
                  ...p,
                  score: json.data.battle_score,
                  solved_count: json.data.battle_solved_count ?? p.solved_count,
                  penalty_minutes: json.data.battle_penalty_minutes ?? p.penalty_minutes,
                  finished_at: json.data.battle_finished_at ?? p.finished_at,
                }
              : p
          )
        );
      }
    } catch (e: any) {
      setLastSubmission({ error: 'Error submitting MCQ answer: ' + e.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(battle.join_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const errorCount =
    (runResult && (runResult.compileStderr || runResult.stderr || runResult.status !== 'SUCCESS')) ||
    (lastSubmission && lastSubmission.error)
      ? 1
      : 0;

  return (
    <div className="code-arena-page ide-mode">
      {/* Visual Overlay for Screenshot Blocker */}
      {isScreenHidden && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(11, 15, 25, 0.96)',
          backdropFilter: 'blur(20px)',
          zIndex: 99999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--text-danger, #ef4444)',
          gap: '16px',
        }}>
          <AlertTriangle size={64} style={{ animation: 'bounce 1s infinite' }} />
          <h2 style={{ fontSize: '24px', fontWeight: 800, margin: 0, letterSpacing: '1px' }}>
            SCREENSHOT DETECTED / PROHIBITED!
          </h2>
          <p style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
            Taking screenshots is strictly forbidden during live coding battles.
          </p>
        </div>
      )}
      {/* Above-Header Anti-Cheat Integrity Slot (zero overlap with global navbar or header buttons, zero layout shift) */}
      {isParticipatingLive && antiCheat.anti_cheat_enabled && (
        <div
          role={cheatWarning || myAntiCheatSummary.status !== 'CLEAN' ? 'alert' : 'status'}
          aria-live="polite"
          data-testid="battle-anticheat-banner"
          className={`battle-anticheat-banner-slot ${
            myAntiCheatSummary.status === 'DISQUALIFIED'
              ? 'battle-anticheat-banner-slot--disqualified'
              : myAntiCheatSummary.status === 'FLAGGED'
              ? 'battle-anticheat-banner-slot--flagged'
              : cheatWarning || myAntiCheatSummary.status === 'WARNING'
              ? 'battle-anticheat-banner-slot--warning'
              : 'battle-anticheat-banner-slot--clean'
          }`}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap' }}>
            {myAntiCheatSummary.status === 'CLEAN' && !cheatWarning ? (
              <ShieldCheck size={15} style={{ flexShrink: 0 }} />
            ) : (
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
            )}
            <span style={{ overflowWrap: 'anywhere' }}>
              {myAntiCheatSummary.status === 'DISQUALIFIED'
                ? 'Your participation has been disqualified by the battle host.'
                : myAntiCheatSummary.status === 'FLAGGED'
                ? 'Your battle participation has been flagged due to multiple anti-cheat policy violations.'
                : cheatWarning
                ? cheatWarning
                : myAntiCheatSummary.status === 'WARNING'
                ? `Anti-Cheat Warning (${myAntiCheatSummary.totalViolations}/${myAntiCheatSummary.flagThreshold} before flag). Stay focused inside the contest tab.`
                : 'Integrity Monitor Active — Focus, paste & devtools events are audited.'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <span
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                borderRadius: '9999px',
                background: 'rgba(15, 23, 42, 0.45)',
                border: '1px solid currentColor',
                whiteSpace: 'nowrap',
              }}
            >
              {myAntiCheatSummary.status === 'DISQUALIFIED'
                ? 'Disqualified'
                : myAntiCheatSummary.status === 'FLAGGED'
                ? `Flagged (${myAntiCheatSummary.totalViolations}/${myAntiCheatSummary.flagThreshold})`
                : myAntiCheatSummary.status === 'WARNING'
                ? `Warnings: ${myAntiCheatSummary.totalViolations}/${myAntiCheatSummary.flagThreshold}`
                : `Clean (0/${myAntiCheatSummary.flagThreshold})`}
            </span>
            {cheatWarning && myAntiCheatSummary.status !== 'FLAGGED' && myAntiCheatSummary.status !== 'DISQUALIFIED' && (
              <button
                type="button"
                aria-label="Dismiss anti-cheat notice"
                onClick={() => setCheatWarning(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  padding: '2px',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Compact Battle Room IDE Header Bar */}
      <header className="code-arena-header-compact">


        {/* Center: Timer, Battle Info & Participant Personal Progress */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {(canHostEnterParticipantArena || (isHost && hostArenaView === 'participant')) && (
            <Button size="sm" variant="secondary" onClick={() => setHostArenaView('host')}>
              <Shield size={13} /> Host Dashboard
            </Button>
          )}

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: battle.status === 'COMPLETED' ? 'var(--primary)' : 'var(--neon-gold)', background: battle.status === 'COMPLETED' ? 'var(--subtle-green)' : 'rgba(234,179,8,0.1)', padding: '4px 10px', borderRadius: '12px', fontWeight: 600 }}>
            <Flame size={14} /> {battle.status === 'COMPLETED' ? 'COMPLETED' : battle.status === 'FINALIZING' ? 'FINALIZING' : 'LIVE BATTLE'}
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 700, background: 'var(--subtle-green)', border: '1px solid var(--border)', color: 'var(--primary)', padding: '4px 10px', borderRadius: '12px' }}>
            <span>Score: {userScore} pts</span>
            <span>•</span>
            <span>Solved: {officialSolvedProblemIds.size}/{problems.length}</span>
            <span>•</span>
            <span>Q{activeProblemIdx + 1}/{Math.max(1, problems.length)}</span>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', padding: '4px 10px', borderRadius: 'var(--radius-sm)' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Join Code:</span>
            <strong style={{ fontFamily: 'monospace', color: 'var(--neon-cyan)', fontSize: '12px' }}>{battle.join_code}</strong>
            <button type="button" style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'inline-flex' }} onClick={handleCopyCode} title="Copy join code">
              {copied ? <Check size={13} style={{ color: 'var(--neon-emerald)' }} /> : <Copy size={13} />}
            </button>
          </div>

          <BattleTimer
            endTime={activeEndTime}
            serverNow={isVirtualPractice ? null : serverNow}
            onTimerExpired={() => {
              if (hasTriggeredExpiryRef.current) return;
              hasTriggeredExpiryRef.current = true;
              if (isVirtualPractice) {
                alert('Virtual practice session has expired! You can still submit and test solution drafts.');
              } else {
                setBattle((prev: any) => {
                  const res = mergeMonotonicBattleState(prev, { status: 'FINALIZING' });
                  return res.changed ? res.battle : prev;
                });
                setTimeout(() => {
                  if (!hasLeftBattleRef.current) void syncBattleState();
                }, 600);
              }
            }}
          />
        </div>

        {/* Right: Room Tabs & User Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }} className="code-arena-header-controls-wrapper">
          <div className="code-arena-tabs-container">
            <Button size="sm" variant={activeTab === 'arena' ? 'primary' : 'secondary'} onClick={() => setActiveTab('arena')}>
              <Code2 size={14} /> Arena
            </Button>
            <Button size="sm" variant={activeTab === 'leaderboard' ? 'primary' : 'secondary'} onClick={() => setActiveTab('leaderboard')}>
              {battle.status !== 'COMPLETED' && !isHost ? <Lock size={13} /> : <Trophy size={14} />}
              {battle.status !== 'COMPLETED' && !isHost ? 'Standings Locked' : 'Leaderboard'}
            </Button>
            <Button size="sm" variant={activeTab === 'submissions' ? 'primary' : 'secondary'} onClick={() => setActiveTab('submissions')}>
              <History size={14} /> Submissions
            </Button>
            <Button size="sm" variant={activeTab === 'analytics' ? 'primary' : 'secondary'} onClick={() => setActiveTab('analytics')}>
              <BarChart2 size={14} /> Analytics
            </Button>
          </div>
          {!hasLeftBattle && !isVirtualPractice && ['LOBBY', 'SCHEDULED', 'LIVE', 'FINALIZING'].includes(battle.status) && (!isHost || Boolean(myParticipant)) && (
            <Button
              type="button"
              size="sm"
              variant="danger"
              className="code-arena-leave-btn"
              disabled={isLeaving}
              data-testid="leave-battle-btn"
              onClick={() => {
                suppressFocusViolationUntilRef.current = Date.now() + 3000;
                setLeaveError(null);
                setShowLeaveConfirm(true);
              }}
            >
              <LogOut size={14} /> Leave Battle
            </Button>
          )}
        </div>
      </header>

      {/* Fullscreen Enforcement Banner when configured by battle creator */}
      {isParticipatingLive && antiCheat.anti_cheat_enabled && antiCheat.fullscreen_required && !isFullscreen && (
        <div
          style={{
            margin: '8px 12px 0',
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'rgba(245, 158, 11, 0.14)',
            border: '1px solid rgba(245, 158, 11, 0.45)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '12.5px',
            color: '#fde68a',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
            <ShieldAlert size={16} /> Fullscreen monitoring is enabled for this contest.
          </span>
          <Button size="sm" variant="primary" onClick={() => void toggleWorkspaceFullscreen()}>
            <Maximize2 size={13} /> Enter Fullscreen Mode
          </Button>
        </div>
      )}

      {/* End Battle Summary Modal */}
      {showEndModal && (
        <BattleEndScreen
          battle={battle}
          currentUser={currentUser}
          userStats={{
            rank: userRank ?? '—',
            score: userScore,
            solvedCount: officialSolvedProblemIds.size,
            totalProblems: problems.length,
            accuracy: userAccuracy,
          }}
          onViewLeaderboard={() => {
            setShowEndModal(false);
            setActiveTab('leaderboard');
          }}
          onViewAnalytics={() => {
            setShowEndModal(false);
            setActiveTab('analytics');
          }}
          onClose={() => setShowEndModal(false)}
        />
      )}

      {/* ARENA MAIN VIEW */}
      {activeTab === 'arena' && (
        <div className="code-arena-workspace-container">
          {/* Virtual Practice and Completion Banners */}
          {battle.status === 'COMPLETED' && !isVirtualPractice && !dismissCompletedBanner ? (
            <Card
              style={{
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-xl)',
                padding: 'var(--space-2xl) var(--space-xl)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 'var(--space-lg)',
                maxWidth: '650px',
                margin: '40px auto',
                boxShadow: 'var(--shadow-lg)',
                position: 'relative'
              }}
            >
              {/* Responsive Top Header Row: Left Debuggerzz Logo, Right Partner Logo + Close */}
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                  zIndex: 10,
                }}
              >
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                  title="Debuggerzz • Official Coding Club of BCE"
                >
                  <img
                    src="/images/debuggerzz-logo.png"
                    alt="Debuggerzz"
                    style={{
                      width: '44px',
                      height: '44px',
                      borderRadius: '50%',
                      background: '#ffffff',
                      padding: '2px',
                      border: '2px solid rgba(251, 191, 36, 0.75)',
                      objectFit: 'contain',
                      boxShadow: '0 0 14px rgba(251, 191, 36, 0.25)',
                    }}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {safeOrganizerLogoPreview && (
                    <div
                      style={{
                        background: 'rgba(255,255,255,0.95)',
                        padding: '4px 8px',
                        borderRadius: '10px',
                        border: '1.5px solid rgba(56, 189, 248, 0.5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      title={`Organized by ${organizerName}`}
                    >
                      <img src={safeOrganizerLogoPreview} alt={organizerName} style={{ maxHeight: '36px', maxWidth: '100px', objectFit: 'contain' }} />
                    </div>
                  )}

                  {/* Dismiss cross button */}
                  <button
                    type="button"
                    onClick={() => setDismissCompletedBanner(true)}
                    style={{
                      background: 'var(--secondary)',
                      border: '1px solid var(--border)',
                      color: 'var(--muted-foreground)',
                      cursor: 'pointer',
                      padding: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      borderRadius: 'var(--radius-md)',
                      transition: 'background-color 0.2s, color 0.2s',
                    }}
                    title="Dismiss Banner"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* The Hidden SVG Container for Verified Certificate Download ONLY */}
              {isMounted && issuedCert?.certificate_code && (
                <div style={{ display: 'none' }} suppressHydrationWarning>
                  <PremiumCertificateSvg
                    svgId="battle-certificate-svg-arena"
                    recipientName={studentName}
                    credentialType="BATTLE"
                    resourceTitle={battle.title || 'Code Arena Battle'}
                    issueDateStr={new Date(issuedCert.issued_at || Date.now()).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}
                    score={issuedCert.xp_earned ?? userScore ?? 0}
                    rank={issuedCert.course_rank ?? userRank}
                    certificateCode={issuedCert.certificate_code}
                    verifyUrl={`${siteOrigin}/verify/certificate/${issuedCert.certificate_code}`}
                    organizerName={organizerName}
                    organizerLogo={organizerLogo}
                    instructorName={issuedCert.signature_name || signatoryDefaults.instructorName}
                    instructorDesignation={issuedCert.signature_designation || signatoryDefaults.instructorDesignation}
                    instructorSignature={issuedCert.signature_image_url || issuedCert.instructor_signature || signatoryDefaults.instructorSignature}
                    isWinner={Boolean(issuedCert.is_winner)}
                    certificateTier={issuedCert.certificate_type === 'WINNER' ? 'WINNER' : 'PARTICIPATION'}
                  />
                </div>
              )}

              {/* Center Rank Badge or Trophy Cup */}
              {userRank === 1 ? (
                <div
                  style={{
                    width: '80px',
                    height: '80px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, rgba(254, 240, 138, 0.25), rgba(217, 119, 6, 0.35))',
                    border: '2.5px solid #fbbf24',
                    color: '#fbbf24',
                    display: 'grid',
                    placeItems: 'center',
                    boxShadow: '0 0 25px rgba(251, 191, 36, 0.45)',
                  }}
                  title="Rank 1 - Gold Champion"
                >
                  <span style={{ fontSize: '42px', lineHeight: 1 }}>🥇</span>
                </div>
              ) : userRank === 2 ? (
                <div
                  style={{
                    width: '80px',
                    height: '80px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, rgba(241, 245, 249, 0.25), rgba(148, 163, 184, 0.35))',
                    border: '2.5px solid #e2e8f0',
                    color: '#e2e8f0',
                    display: 'grid',
                    placeItems: 'center',
                    boxShadow: '0 0 25px rgba(226, 232, 240, 0.35)',
                  }}
                  title="Rank 2 - Silver Runner Up"
                >
                  <span style={{ fontSize: '42px', lineHeight: 1 }}>🥈</span>
                </div>
              ) : userRank === 3 ? (
                <div
                  style={{
                    width: '80px',
                    height: '80px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, rgba(255, 237, 213, 0.25), rgba(249, 115, 22, 0.35))',
                    border: '2.5px solid #f97316',
                    color: '#f97316',
                    display: 'grid',
                    placeItems: 'center',
                    boxShadow: '0 0 25px rgba(249, 115, 22, 0.35)',
                  }}
                  title="Rank 3 - Bronze Achiever"
                >
                  <span style={{ fontSize: '42px', lineHeight: 1 }}>🥉</span>
                </div>
              ) : (
                <div
                  style={{
                    width: '80px',
                    height: '80px',
                    borderRadius: '50%',
                    background: 'var(--subtle-green)',
                    border: '2px solid var(--primary)',
                    color: 'var(--primary)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                  title="Battle Finisher"
                >
                  <Trophy size={38} />
                </div>
              )}

              <div>
                <h2 style={{ fontSize: '26px', fontWeight: 700, margin: '4px 0', color: 'var(--foreground)' }}>
                  Thank You for Participating
                </h2>

                {/* Participant and Organizer Info */}
                <div style={{ margin: '10px 0 6px 0', fontSize: '14px', color: 'var(--foreground)', fontWeight: 600 }}>
                  Participant: <span style={{ color: 'var(--primary)' }}>{studentName}</span>
                  <span style={{ margin: '0 8px', color: 'var(--border)' }}>|</span>
                  Organized by: <span style={{ color: 'var(--foreground)' }}>{organizerName}</span>
                </div>

                <p style={{ color: 'var(--muted-foreground)', fontSize: '14px', lineHeight: 1.6, marginTop: '6px' }}>
                  The battle <strong>{battle.title}</strong> has ended. Coding workspace and submissions are now closed.
                </p>
              </div>

              <div style={{
                background: 'var(--secondary)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                padding: '16px 20px',
                width: '100%',
                display: 'flex',
                flexWrap: 'wrap',
                gap: '16px',
                justifyContent: 'space-around',
                margin: '8px 0'
              }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>Rank</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--foreground)' }}>
                    {userRank ? `#${userRank}` : '—'}
                  </span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>Score</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--primary)' }}>{userScore} pts</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', textTransform: 'uppercase' }}>Solved</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: 'var(--primary)' }}>{officialSolvedProblemIds.size} / {problems.length}</span>
                </div>
              </div>

              {!issuedCert?.certificate_code && (
                <div style={{ fontSize: '12.5px', color: 'var(--warning-foreground)', background: 'var(--warning-subtle)', border: '1px solid var(--warning-border)', borderRadius: 'var(--radius-md)', padding: '10px 14px', width: '100%' }}>
                  {certError ||
                    (!myParticipant
                      ? 'Official certificates are restricted strictly to registered contest participants who solve at least 1 problem.'
                      : 'Solve at least 1 problem as an eligible participant without anti-cheat flags to unlock your official certificate.')}
                </div>
              )}

              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
                {/* 3-Option Download Dropdown Button — ONLY active when certificate genuinely issued */}
                {issuedCert?.certificate_code && (
                <>
                <div ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
                  <Button
                    variant="primary"
                    onClick={() => setShowDownloadDropdown(!showDownloadDropdown)}
                  >
                    <Download size={16} /> Download Certificate <ChevronDown size={14} />
                  </Button>

                  {showDownloadDropdown && (
                    <div
                      style={{
                        position: 'absolute',
                        bottom: 'calc(100% + 8px)',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        background: 'var(--card)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-lg)',
                        padding: '8px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        minWidth: 'min(230px, 85vw)',
                        zIndex: 1000,
                        boxShadow: 'var(--shadow-dropdown)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => { setShowDownloadDropdown(false); downloadPNG(); }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                          padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'transparent',
                          border: 'none', color: 'var(--foreground)', fontSize: '13px', fontWeight: 600,
                          cursor: 'pointer', textAlign: 'left', transition: 'background-color 0.15s',
                        }}
                      >
                        <ImageIcon size={16} style={{ color: 'var(--primary)' }} />
                        <div>
                          <div>PNG Certificate</div>
                          <div style={{ fontSize: '10px', color: 'var(--muted-foreground)' }}>High-res image (.png)</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setShowDownloadDropdown(false); downloadJPG(); }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                          padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'transparent',
                          border: 'none', color: 'var(--foreground)', fontSize: '13px', fontWeight: 600,
                          cursor: 'pointer', textAlign: 'left', transition: 'background-color 0.15s',
                        }}
                      >
                        <FileImage size={16} style={{ color: 'var(--primary)' }} />
                        <div>
                          <div>JPG Certificate</div>
                          <div style={{ fontSize: '10px', color: 'var(--muted-foreground)' }}>Standard image (.jpg)</div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setShowDownloadDropdown(false); downloadCertificate(); }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '10px', width: '100%',
                          padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'transparent',
                          border: 'none', color: 'var(--foreground)', fontSize: '13px', fontWeight: 600,
                          cursor: 'pointer', textAlign: 'left', transition: 'background-color 0.15s',
                        }}
                      >
                        <FileCode size={16} style={{ color: 'var(--primary)' }} />
                        <div>
                          <div>SVG Certificate</div>
                          <div style={{ fontSize: '10px', color: 'var(--muted-foreground)' }}>Vector graphics file (.svg)</div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                <Button
                  variant="secondary"
                  onClick={shareToStatus}
                >
                  <Share2 size={16} /> Share to Status
                </Button>
                </>
                )}

                <Button
                  variant="secondary"
                  onClick={() => {
                    setIsVirtualPractice(true);
                    setVirtualStartTime(new Date().toISOString());
                  }}
                  style={{
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  ⚡ Practice Mode
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setActiveTab('leaderboard')}
                  style={{ fontWeight: 700 }}
                >
                  🏆 View Leaderboard
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setActiveTab('analytics')}
                  style={{ fontWeight: 700 }}
                >
                  📊 View Analytics
                </Button>
              </div>
            </Card>
          ) : (
            <>
              {isVirtualPractice && (
                <Card
                  style={{
                    background: 'var(--subtle-green)',
                    border: '1px solid var(--primary)',
                    borderRadius: 'var(--radius-lg)',
                    padding: 'var(--space-md) var(--space-lg)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '12px',
                  }}
                >
                  <div style={{ textAlign: 'left' }}>
                    <h3 style={{ fontSize: '14px', fontWeight: 800, color: 'var(--neon-emerald)', margin: 0 }}>
                      ⚡ Virtual Practice / Re-Attempt Mode
                    </h3>
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 0 0 0' }}>
                      Solving problems in retry mode. Submissions are for practice only and do not affect the official lobby scoreboard.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (confirm('Exit virtual practice mode? Your code drafts are saved, but the virtual timer will reset.')) {
                        setIsVirtualPractice(false);
                        setVirtualStartTime(null);
                      }
                    }}
                    style={{ fontWeight: 700 }}
                  >
                    Exit Practice
                  </Button>
                </Card>
              )}

          {/* Problem Selector Tabs */}
          <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
            {problems.map((p, idx) => {
              const isSolved = solvedProblemIds.has(p.id);
              const isActive = activeProblemIdx === idx;

              return (
                <button
                  key={p.id}
                  type="button"
                  className={`oj-tab ${isActive ? 'active' : ''}`}
                  style={{
                    padding: '8px 16px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    border: isSolved ? '1px solid var(--neon-emerald)' : undefined,
                  }}
                  onClick={() => handleSelectProblem(idx)}
                >
                  {isSolved ? (
                    <CheckCircle2 size={14} style={{ color: 'var(--neon-emerald)' }} />
                  ) : (
                    <span style={{ fontSize: '11px', opacity: 0.6 }}>#{idx + 1}</span>
                  )}
                  <span>{p.title}</span>
                  {parseMcqProblem(p) && (
                    <span style={{ fontSize: '9px', background: 'var(--subtle-green)', color: 'var(--primary)', border: '1px solid var(--border)', padding: '1px 5px', borderRadius: '4px', fontWeight: 700 }}>
                      MCQ
                    </span>
                  )}
                  <span style={{ fontSize: '10px', color: 'var(--neon-gold)', fontWeight: 700 }}>
                    {p.points || 100}pts
                  </span>
                </button>
              );
            })}
          </div>

          {/* 3-Pane IDE Layout */}
          {currentProblem ? (
            <div className="code-arena-ide-layout">
              {/* Left Statement Panel */}
              <section className="code-statement-panel">
                <ProblemStatementRenderer
                  problem={currentProblem}
                  hideExplanation={shouldHideBattleExplanation({ battleStatus: battle.status, isVirtualPractice })}
                  disableAssistance={Boolean(isAiLockSubject && antiCheat.disable_ai_assistant !== false)}
                />
              </section>

               {/* Right Workspace Panel (MCQ Solver OR Code Editor) */}
              {currentMcq ? (
                <section className="code-workspace-panel mcq-workspace-panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--glass-border)', paddingBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '9999px', fontSize: '11px', fontWeight: 800, background: 'var(--subtle-green)', color: 'var(--primary)', border: '1px solid var(--border)' }}>
                        {currentMcq.selectionMode === 'multiple' ? <CheckSquare size={13} /> : <CircleDot size={13} />}
                        {currentMcq.selectionMode === 'multiple' ? 'Multiple Correct (Select all that apply)' : 'Single Choice (Select 1 option)'}
                      </span>
                    </div>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: 'var(--neon-gold)' }}>
                      +{currentProblem.points || 100} pts
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {currentMcq.options.map((optionText, optIdx) => {
                      const selectedList = mcqSelections[currentProblem.id] || [];
                      const isChecked = selectedList.includes(optIdx);
                      const letter = MCQ_OPTION_LABELS[optIdx];
                      const isLocked = battle.status === 'COMPLETED' && !isVirtualPractice;

                      return (
                        <button
                          key={letter}
                          type="button"
                          disabled={isLocked || submitting}
                          aria-pressed={isChecked}
                          onClick={() => handleToggleMcqOption(currentProblem.id, optIdx, currentMcq.selectionMode)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            width: '100%',
                            textAlign: 'left',
                            padding: '12px 14px',
                            borderRadius: '12px',
                            cursor: isLocked ? 'not-allowed' : 'pointer',
                            background: isChecked ? 'var(--subtle-green)' : 'var(--card)',
                            border: isChecked ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                            color: 'var(--foreground)',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          <span
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: currentMcq.selectionMode === 'single' ? '9999px' : '8px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 800,
                              fontSize: '13px',
                              flexShrink: 0,
                              background: isChecked ? 'var(--neon-cyan)' : 'rgba(255,255,255,0.06)',
                              color: isChecked ? '#020617' : 'var(--text-secondary)',
                              border: isChecked ? 'none' : '1px solid var(--glass-border)',
                            }}
                          >
                            {isChecked ? <Check size={16} /> : letter}
                          </span>
                          <span style={{ fontSize: '14px', fontWeight: isChecked ? 700 : 500, lineHeight: 1.45, wordBreak: 'break-word' }}>
                            {optionText}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Submit & Quick Navigation Controls */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <Button
                        type="button"
                        onClick={handleSubmitMcq}
                        isLoading={submitting}
                        disabled={submitting || (battle.status === 'COMPLETED' && !isVirtualPractice)}
                      >
                        <Send size={14} /> {submitting ? 'Submitting...' : 'Submit Answer'}
                      </Button>

                      {activeProblemIdx < problems.length - 1 ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => handleSelectProblem(activeProblemIdx + 1)}
                        >
                          Next Question <ArrowRight size={14} />
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => setActiveTab('leaderboard')}
                        >
                          <Trophy size={14} /> View Leaderboard
                        </Button>
                      )}
                    </div>

                    {solvedProblemIds.has(currentProblem.id) && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 700, color: 'var(--neon-emerald)' }}>
                        <CheckCircle2 size={15} /> Question Solved
                      </span>
                    )}
                  </div>

                  {/* Submission Result Card */}
                  {lastSubmission && (
                    <div
                      style={{
                        padding: '12px 14px',
                        borderRadius: '10px',
                        background: lastSubmission.error
                          ? 'rgba(239,68,68,0.12)'
                          : lastSubmission.status === 'ACCEPTED'
                          ? 'rgba(16,185,129,0.12)'
                          : 'rgba(245,158,11,0.12)',
                        border: lastSubmission.error
                          ? '1px solid rgba(239,68,68,0.4)'
                          : lastSubmission.status === 'ACCEPTED'
                          ? '1px solid rgba(16,185,129,0.4)'
                          : '1px solid rgba(245,158,11,0.4)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      {lastSubmission.error ? (
                        <span style={{ color: '#fca5a5', fontSize: '13px', fontWeight: 700 }}>
                          {typeof lastSubmission.error === 'string'
                            ? lastSubmission.error
                            : lastSubmission.error?.message || 'Submission failed'}
                        </span>
                      ) : (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                            <strong style={{ fontSize: '13px', color: lastSubmission.status === 'ACCEPTED' ? 'var(--neon-emerald)' : '#fbbf24' }}>
                              {lastSubmission.status === 'ACCEPTED'
                                ? `Correct Answer! (+${currentProblem.points || 100} pts)`
                                : 'Incorrect Selection — Try again'}
                            </strong>
                            {lastSubmission.created_at && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
                                <Clock size={12} /> Submitted at {formatExactTimestamp(lastSubmission.created_at)}
                              </span>
                            )}
                          </div>
                          {!shouldHideBattleExplanation({ battleStatus: battle.status, isVirtualPractice }) &&
                            lastSubmission.status === 'ACCEPTED' &&
                            currentProblem.explanation && (
                              <div style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                                <strong>Explanation:</strong>
                                <MarkdownRenderer content={currentProblem.explanation} compact />
                              </div>
                            )}
                        </>
                      )}
                    </div>
                  )}
                </section>
              ) : (
               /* Right Coding IDE Panel */
              <section
                className={`code-workspace-panel ${
                  activeRightTab === 'editor'
                    ? 'show-editor'
                    : activeRightTab === 'results'
                    ? 'show-results'
                    : 'show-split'
                }`}
              >
                {/* Right panel view toggle */}
                <div className="right-panel-view-toggle">
                  <button
                    type="button"
                    className={`view-toggle-btn ${activeRightTab === 'split' ? 'active' : ''}`}
                    onClick={() => setActiveRightTab('split')}
                  >
                    <Columns2 size={14} /> Split
                  </button>
                  <button
                    type="button"
                    className={`view-toggle-btn ${activeRightTab === 'editor' ? 'active' : ''}`}
                    onClick={() => setActiveRightTab('editor')}
                  >
                    <Terminal size={14} /> Terminal
                  </button>
                  <button
                    type="button"
                    className={`view-toggle-btn ${activeRightTab === 'results' ? 'active' : ''}`}
                    onClick={() => setActiveRightTab('results')}
                  >
                    <Play size={14} /> Result
                  </button>
                </div>

                {/* Split / Parallel Workspace Body */}
                <div ref={workspaceBodyRef} className="code-workspace-body-split">
                {/* Monaco Container with protections and captures */}
                 <div
                  className={`code-monaco-wrapper ${isFullscreen ? 'code-editor-fullscreen' : ''}`}
                  style={{
                    flex: isFullscreen
                      ? '1 1 100%'
                      : activeRightTab === 'split'
                      ? `0 0 calc(${editorWidthPct}% - 4px)`
                      : activeRightTab === 'editor'
                      ? '1 1 100%'
                      : '0 0 0',
                    width: isFullscreen
                      ? '100%'
                      : activeRightTab === 'split'
                      ? `calc(${editorWidthPct}% - 4px)`
                      : activeRightTab === 'editor'
                      ? '100%'
                      : '0',
                    display: !isFullscreen && activeRightTab === 'results' ? 'none' : 'flex',
                  }}
                  {...createBattleClipboardProps({
                    blockExternalPaste: Boolean(
                      isParticipatingLive &&
                        antiCheat.anti_cheat_enabled &&
                        antiCheat.block_external_paste
                    ),
                    showWarningToast: Boolean(antiCheat.enable_warnings !== false),
                    onExternalPasteBlocked: () => {
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('bce:battle-paste-blocked'));
                      }
                    },
                  })}
                >
                  <div className="code-editor-toolbar">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>Language:</span>
                      <select
                        className="oj-meta-select"
                        value={language}
                        onChange={(e) => handleSelectLanguage(e.target.value as CodeLanguage)}
                      >
                        <option value="cpp17">C++17</option>
                        <option value="c">C</option>
                        <option value="java">Java</option>
                        <option value="python">Python</option>
                        <option value="javascript">JavaScript</option>
                      </select>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {/* Save Button and Status indicator */}
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginRight: '6px' }}>
                        {saveStatus}
                      </span>
                      <button
                        type="button"
                        onClick={handleManualSave}
                        style={{
                          background: 'var(--subtle-green)',
                          border: '1px solid var(--border)',
                          color: 'var(--primary)',
                          fontSize: '11px',
                          padding: '4px 10px',
                          borderRadius: 'var(--radius-sm)',
                          fontWeight: 600,
                          cursor: 'pointer',
                          marginRight: '8px',
                        }}
                      >
                        Save
                      </button>

                      <button
                        type="button"
                        className="oj-icon-btn"
                        aria-label="Reset code template"
                        title="Reset code template"
                        onClick={resetCode}
                      >
                        <RotateCcw size={14} />
                      </button>
                      <button
                        type="button"
                        className="oj-icon-btn"
                        aria-label={isFullscreen ? 'Exit Fullscreen' : 'Maximize Editor Mode'}
                        title={isFullscreen ? 'Exit Fullscreen Mode' : 'Maximize Editor Mode'}
                        onClick={() => void toggleWorkspaceFullscreen()}
                      >
                        {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      </button>
                    </div>
                  </div>

                  <Editor
                    height={isFullscreen ? 'calc(100vh - 50px)' : '100%'}
                    theme="vs-dark"
                    language={language === 'cpp17' ? 'cpp' : language}
                    value={code}
                    onChange={(v) => handleCodeChange(v || '')}
                    beforeMount={registerMonacoIntelliSense}
                    onMount={(editor) => {
                      editorRef.current = editor;
                      // Record internal Monaco selections so in-editor copy/cut + paste works reliably
                      editor.onKeyDown((ev) => {
                        const isCopyOrCut = (ev.ctrlKey || ev.metaKey) && (ev.code === 'KeyC' || ev.code === 'KeyX');
                        if (isCopyOrCut) {
                          const model = editor.getModel();
                          const sel = editor.getSelection();
                          if (model && sel && !sel.isEmpty()) {
                            recordInternalCopy(model.getValueInRange(sel));
                          }
                        }
                      });
                    }}
                    options={{
                       automaticLayout: true,
                       minimap: { enabled: false },
                       fontSize: 13,
                       lineNumbers: 'on',
                       renderLineHighlight: 'all',
                       contextmenu: false,
                       ...intelliSenseEditorOptions,
                    }}
                  />
                </div>

                {/* Draggable Vertical Splitter between Terminal Editor & Results */}
                {!isFullscreen && activeRightTab === 'split' && (
                  <div
                    className={`vertical-resizer-slider ${isResizingVertical ? 'active' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setIsResizingVertical(true);
                    }}
                    title="Drag left or right to resize Terminal & Result"
                  >
                    <div className="slider-handle-pill" />
                  </div>
                )}

                {/* Right Column: Console & Judge Results + Custom Stdin Input */}
                <div
                  ref={consoleParentContainerRef}
                  className="console-testcases-container"
                  style={{
                    flex: isFullscreen
                      ? '0 0 0'
                      : activeRightTab === 'results'
                      ? '1 1 100%'
                      : activeRightTab === 'editor'
                      ? '0 0 0'
                      : `1 1 calc(${100 - editorWidthPct}% - 4px)`,
                    width: isFullscreen
                      ? '0'
                      : activeRightTab === 'results'
                      ? '100%'
                      : activeRightTab === 'editor'
                      ? '0'
                      : `calc(${100 - editorWidthPct}% - 4px)`,
                    height: '100%',
                    minWidth: 0,
                    display: isFullscreen || activeRightTab === 'editor' ? 'none' : 'flex',
                    flexDirection: 'column',
                    gap: 0,
                    overflow: 'hidden',
                  }}
                >
                {/* Console & Results Wrapper */}
                <div
                  className="oj-console-wrapper"
                  style={{
                    flex: `0 0 calc(${consoleVsStdinSplit}% - 4px)`,
                    height: `calc(${consoleVsStdinSplit}% - 4px)`,
                    minHeight: '130px',
                    overflowY: 'auto',
                  }}
                >
                  <div className="oj-output-header">
                    <span className="oj-output-title">Console & Evaluation</span>
                    <div className="oj-control-btns">
                      <button
                        type="button"
                        className="btn-run-secondary"
                        disabled={running || submitting || (battle.status === 'COMPLETED' && !isVirtualPractice)}
                        onClick={handleRunCode}
                      >
                        {running ? <LoaderCircle size={15} className="animate-spin" /> : <Play size={15} />}
                        {running ? 'Running...' : 'Run'}
                      </button>

                      <button
                        type="button"
                        className="btn-submit-primary"
                        disabled={running || submitting || (battle.status === 'COMPLETED' && !isVirtualPractice)}
                        onClick={handleSubmitCode}
                      >
                        {submitting ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />}
                        {submitting ? 'Judging...' : 'Submit'}
                      </button>
                    </div>
                  </div>

                  {/* Tabs */}
                  <div className="oj-tabs-bar">
                    <button
                      type="button"
                      className={`oj-tab ${consoleTab === 'output' ? 'active' : ''}`}
                      onClick={() => setConsoleTab('output')}
                    >
                      Output
                    </button>
                    <button
                      type="button"
                      className={`oj-tab ${consoleTab === 'error' ? 'active' : ''}`}
                      onClick={() => setConsoleTab('error')}
                    >
                      Error {errorCount > 0 && <span className="oj-err-badge">{errorCount}</span>}
                    </button>
                    <button
                      type="button"
                      className={`oj-tab ${consoleTab === 'input' ? 'active' : ''}`}
                      onClick={() => setConsoleTab('input')}
                    >
                      Input
                    </button>
                    <button
                      type="button"
                      className={`oj-tab ${consoleTab === 'tests' ? 'active' : ''}`}
                      onClick={() => setConsoleTab('tests')}
                    >
                      Tests
                    </button>
                  </div>

                  {/* Body */}
                  <div className="oj-console-body">
                    {consoleTab === 'output' && (
                      !runResult && !lastSubmission ? (
                        <div className="oj-empty-state">
                          <div className="oj-terminal-icon-box">
                            <Terminal size={22} />
                            <span className="oj-check-badge">
                              <CheckCircle2 size={12} />
                            </span>
                          </div>
                          <p className="oj-empty-title">Console ready</p>
                          <p className="oj-empty-sub">Run or submit code to view execution details and test case results.</p>
                        </div>
                      ) : runResult ? (
                        <div>
                          <div className={`oj-status-banner oj-status-${runResult.status}`}>
                            {runResult.status === 'SUCCESS' ? '✓ Program Executed Successfully' : `● ${runResult.status}`}
                          </div>
                          <pre className="oj-code-block">
                            {runResult.stdout ? runResult.stdout : <span className="text-secondary">Program executed cleanly with no stdout output.</span>}
                          </pre>
                        </div>
                      ) : lastSubmission ? (
                        <div>
                          <div className={`oj-status-banner oj-status-${lastSubmission.status || 'ACCEPTED'}`}>
                            {lastSubmission.status === 'ACCEPTED' ? '✓ Accepted' : `● ${lastSubmission.status || 'Evaluated'}`}
                          </div>
                          <p style={{ fontSize: '12px', color: 'var(--text-main)', margin: '4px 0' }}>
                            Submission ID: <strong style={{ fontFamily: 'monospace' }}>{lastSubmission.id || 'N/A'}</strong>
                          </p>
                        </div>
                      ) : null
                    )}

                    {consoleTab === 'error' && (
                      !runResult && !lastSubmission ? (
                        <div className="oj-empty-state">
                          <p className="oj-empty-sub">No errors recorded.</p>
                        </div>
                      ) : runResult ? (
                        <div>
                          <div className={`oj-status-banner oj-status-${runResult.status}`}>
                            {runResult.status === 'COMPILATION_ERROR'
                              ? '● Compilation Error'
                              : runResult.status === 'SYSTEM_ERROR'
                              ? '⚠ Execution Server Unavailable'
                              : '● Error Output'}
                          </div>
                          <pre className="oj-code-block oj-code-error">
                            {runResult.compileStderr || runResult.stderr || runResult.message || 'No error output.'}
                          </pre>
                        </div>
                      ) : lastSubmission?.error ? (
                        <div>
                          <div className="oj-status-banner oj-status-SYSTEM_ERROR">
                            ● Submission Error
                          </div>
                          <pre className="oj-code-block oj-code-error">
                            {typeof lastSubmission.error === 'string'
                              ? lastSubmission.error
                              : lastSubmission.error?.message || 'Submission failed'}
                          </pre>
                        </div>
                      ) : null
                    )}

                    {consoleTab === 'input' && (
                      <pre className="oj-code-block">
                        {stdin ? stdin : <span className="text-secondary">No custom stdin input provided.</span>}
                      </pre>
                    )}

                    {consoleTab === 'tests' && (
                      lastSubmission ? (() => {
                        let parsedCaseResults: any[] = [];
                        try {
                          const parsed =
                            typeof lastSubmission.runtime_output === 'string'
                              ? JSON.parse(lastSubmission.runtime_output)
                              : lastSubmission.runtime_output;
                          if (Array.isArray(parsed)) parsedCaseResults = parsed;
                        } catch {
                          parsedCaseResults = [];
                        }

                        return (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div className={`oj-status-banner oj-status-${lastSubmission.status || 'ACCEPTED'}`}>
                            {lastSubmission.status === 'ACCEPTED'
                              ? '✓ Accepted — All Tests Passed'
                              : `● ${lastSubmission.status || 'Evaluated'}`}
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                background: 'var(--bg-card)',
                                border: '1px solid var(--glass-border)',
                                padding: '8px 12px',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '12px',
                              }}
                            >
                              <span style={{ fontWeight: 600 }}>Test Cases Evaluated</span>
                              <strong style={{ color: lastSubmission.status === 'ACCEPTED' ? 'var(--neon-emerald)' : '#f87171' }}>
                                {lastSubmission.passed_tests || 0} / {lastSubmission.total_tests || 1} Passed
                              </strong>
                            </div>

                            {parsedCaseResults.length > 0 && parsedCaseResults.map((tc, tcIdx) => (
                              <div
                                key={tcIdx}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  background: 'var(--bg-card)',
                                  border: '1px solid var(--glass-border)',
                                  padding: '6px 12px',
                                  borderRadius: 'var(--radius-sm)',
                                  fontSize: '12px',
                                }}
                              >
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {tc.isHidden ? `Hidden Judge Case #${tcIdx + 1}` : `Sample Case #${tcIdx + 1}`}
                                </span>
                                <span style={{ color: tc.passed ? 'var(--neon-emerald)' : '#f87171', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  {tc.passed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                                  {tc.passed ? 'Passed' : (tc.status || 'Failed')}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                        );
                      })() : (
                        <div className="oj-empty-state">
                          <p className="oj-empty-sub">Submit your solution to evaluate battle test cases.</p>
                        </div>
                      )
                    )}
                  </div>
                </div>

                {/* Draggable Horizontal Resizer between Console Results & Custom Stdin */}
                <div
                  className={`console-testcase-resizer-slider ${isResizingConsoleVsStdin ? 'active' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsResizingConsoleVsStdin(true);
                  }}
                  title="Drag up or down to resize Console & Input"
                >
                  <div className="slider-handle-pill" />
                </div>

                {/* Custom Input Terminal Card */}
                <div
                  className="oj-input-card"
                  style={{
                    flex: `1 1 calc(${100 - consoleVsStdinSplit}% - 4px)`,
                    height: `calc(${100 - consoleVsStdinSplit}% - 4px)`,
                    minHeight: '100px',
                    overflowY: 'auto',
                  }}
                >
                  <div className="oj-input-header">
                    <span className="oj-input-title">
                      <Terminal size={14} style={{ color: 'var(--primary)' }} /> Custom Stdin Input
                    </span>
                    <div className="oj-icon-actions" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {currentProblem?.examples && currentProblem.examples.length > 0 && (
                        <select
                          aria-label="Select sample input example"
                          style={{
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--primary)',
                            fontSize: '11px',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                          }}
                          onChange={(e) => {
                            const idx = parseInt(e.target.value, 10);
                            if (!isNaN(idx) && currentProblem.examples && currentProblem.examples[idx]) {
                              setStdin(currentProblem.examples[idx].input);
                              setConsoleTab('input');
                            }
                          }}
                          defaultValue=""
                        >
                          <option value="" disabled>
                            Use Example...
                          </option>
                          {currentProblem.examples.map((s: any, idx: number) => (
                            <option key={idx} value={idx}>
                              {s.explanation || `Example ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="oj-icon-btn"
                        aria-label="Clear custom input"
                        title="Clear input"
                        onClick={() => setStdin('')}
                      >
                        <Trash2 size={13} />
                      </button>
                      <button
                        type="button"
                        className="oj-icon-btn"
                        aria-label="Copy input"
                        title="Copy input"
                        onClick={() => {
                          if (stdin) navigator.clipboard.writeText(stdin);
                        }}
                      >
                        <Copy size={13} />
                      </button>
                    </div>
                  </div>
                  <textarea
                    className="oj-input-textarea"
                    placeholder="Enter custom stdin for Run Code..."
                    value={stdin}
                    onChange={(e) => setStdin(e.target.value)}
                  />
                </div>
                </div>
                </div>
              </section>
              )}
            </div>
          ) : problems.length > 0 ? (
            <Card variant="glass" style={{ textAlign: 'center', padding: 'var(--space-xl)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
              <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Selected problem index is unavailable.</p>
              <Button size="sm" onClick={() => void handleSelectProblem(0)}>Return to Problem #1</Button>
            </Card>
          ) : (
            <Card variant="glass" style={{ textAlign: 'center', padding: 'var(--space-xl)' }}>
              <p>No problems configured for this battle.</p>
            </Card>
          )}
            </>
          )}
        </div>
      )}

      {/* LEADERBOARD VIEW (Strict Phase 4 Lock for participants until COMPLETED & finalized) */}
      {activeTab === 'leaderboard' && (() => {
        if (battle.status !== 'COMPLETED' && !isHost) {
          return (
            <Card variant="glass" style={{ padding: 'var(--space-xl)', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', maxWidth: '580px', margin: '24px auto' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'rgba(251, 191, 36, 0.14)', border: '1px solid rgba(251, 191, 36, 0.4)', display: 'grid', placeItems: 'center', color: '#fbbf24' }}>
                <Lock size={26} />
              </div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>
                {battle.status === 'FINALIZING' ? 'Results Finalizing...' : 'Official Leaderboard Locked'}
              </h2>
              <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.6 }}>
                {battle.status === 'FINALIZING'
                  ? 'All submissions received before the deadline are finishing evaluation. Official standings will unlock momentarily.'
                  : 'Participant standings remain locked while the contest is active. Focus on solving problems — your personal progress is tracked in the header.'}
              </p>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--neon-cyan)' }}>Your Score: {userScore} pts</span>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--neon-emerald)' }}>Solved: {officialSolvedProblemIds.size}/{problems.length}</span>
              </div>
              <Button size="sm" variant="primary" onClick={() => setActiveTab('arena')}>
                Back to Arena Problems
              </Button>
            </Card>
          );
        }
        const totalItems = rankedParticipants.length;
        const totalPages = Math.max(1, Math.ceil(totalItems / LEADERBOARD_PAGE_SIZE));
        const safePage = Math.min(leaderboardPage, totalPages);
        const startIdx = (safePage - 1) * LEADERBOARD_PAGE_SIZE;
        const pagedParticipants = rankedParticipants.slice(startIdx, startIdx + LEADERBOARD_PAGE_SIZE);

        const podiumEntries = rankedParticipants.slice(0, 3).map((pt) => {
          const studentId = pt.student_id || pt.profiles?.id || `p-${pt.rank}`;
          const elapsedStr = formatExactElapsedMs(pt.elapsed_ms);
          const clockStr = formatExactTimestamp(pt.finished_at);
          const timeLabel = elapsedStr
            ? clockStr
              ? `${elapsedStr} (${clockStr})`
              : elapsedStr
            : clockStr || 'In progress';

          return {
            id: studentId,
            rank: pt.rank,
            name: pt.profiles?.full_name || pt.student?.full_name || 'Anonymous Student',
            avatar_url: pt.profiles?.avatar_url || null,
            primaryMetric: `${pt.score || 0} pts`,
            exactTimeLabel: pt.finished_at ? timeLabel : null,
            exactTimeTooltip: pt.finished_at
              ? `Exact final submission: ${new Date(pt.finished_at).toLocaleString()}`
              : 'No scored submission yet',
            isCurrentUser: studentId === currentUser?.id,
          };
        });

        return (
          <Card variant="glass" style={{ padding: 'var(--space-lg)', position: 'relative' }}>
            <LeaderboardCelebration triggerKey={leaderboardCelebrateTick} intensity="grand" />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: 'var(--space-md)' }}>
              <div>
                <h2 style={{ fontSize: 'var(--text-md)', fontWeight: 700, margin: 0 }}>
                  🏆 {battle.status === 'COMPLETED' ? 'Official Final Standings' : 'Battle Leaderboard'} ({totalItems} participants)
                </h2>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {hydratedConfig.scoring_mode === 'ICPC'
                    ? `ICPC Ranking: Solved DESC • Penalty ASC (+${hydratedConfig.icpc_penalty_minutes}m/wrong)`
                    : 'Points Ranking: Score DESC • Solved DESC • Penalty & Completion Time tie-breaker'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setLeaderboardCelebrateTick((t) => t + 1)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--subtle-green)',
                  border: '1px solid var(--subtle-green-border)',
                  color: 'var(--primary)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <PartyPopper size={14} /> Celebrate
              </button>
            </div>

            {battle.status === 'COMPLETED' && (
              <BattleWinnerAnnouncement
                battleTitle={battle?.title}
                topThree={podiumEntries}
                onReplayCelebration={() => setLeaderboardCelebrateTick((t) => t + 1)}
              />
            )}

            {podiumEntries.length > 0 && <LeaderboardPodium entries={podiumEntries} />}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {pagedParticipants.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '13px' }}>
                  No participants have joined yet.
                </div>
              ) : pagedParticipants.map((pt, idx) => {
                const isSelf = (pt.student_id || pt.profiles?.id) === currentUser?.id;
                const elapsedLabel = formatExactElapsedMs(pt.elapsed_ms);
                const clockLabel = formatExactTimestamp(pt.finished_at);
                const exactSubmitDisplay = pt.finished_at
                  ? elapsedLabel && clockLabel
                    ? `${elapsedLabel} • ${clockLabel}`
                    : elapsedLabel || clockLabel
                  : 'No submission yet';

                return (
                  <div
                    key={pt.student_id || idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                      background: isSelf ? 'var(--subtle-green)' : 'var(--card)',
                      border: isSelf ? '1px solid var(--subtle-green-border)' : '1px solid var(--border)',
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 200px' }}>
                      <span style={{ fontWeight: 700, fontSize: 'var(--text-sm)', minWidth: '30px', color: pt.rank <= 3 ? 'var(--primary)' : 'var(--muted-foreground)' }}>
                        #{pt.rank}
                      </span>
                      <div style={{ fontWeight: isSelf ? 700 : 600, fontSize: 'var(--text-sm)', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0, color: 'var(--foreground)' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {pt.profiles?.full_name || pt.student?.full_name || 'Anonymous Student'} {isSelf && <span style={{ color: 'var(--primary)' }}>(You)</span>}
                        </span>
                        {pt.is_flagged && (
                          <span 
                            style={{ 
                              background: 'var(--destructive-subtle)', 
                              color: 'var(--destructive)', 
                              fontSize: '10px', 
                              padding: '2px 6px', 
                              borderRadius: '4px', 
                              fontWeight: 700, 
                              border: '1px solid var(--destructive-border)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '2px',
                            }}
                            title={isHost
                              ? `Violations — Paste: ${pt.suspicious_paste_count || 0}, Tabs: ${pt.tab_switch_count || 0}, Focus: ${pt.focus_loss_count || 0}, DevTools: ${pt.devtools_count || 0}`
                              : 'Flagged by contest anti-cheat'}
                          >
                            <AlertTriangle size={10} /> {isHost ? 'SUSPICIOUS' : 'FLAGGED'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '11px', color: 'var(--muted-foreground)', fontWeight: 600 }}>
                        {pt.solved_count ?? 0} solved • {pt.penalty_minutes ?? 0}m
                      </span>
                      <span
                        title={pt.finished_at ? new Date(pt.finished_at).toLocaleString() : 'No final submission recorded yet'}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--muted-foreground)' }}
                      >
                        <Clock size={12} />
                        {exactSubmitDisplay}
                      </span>
                      <span style={{ fontWeight: 700, color: 'var(--primary)', fontSize: 'var(--text-md)' }}>
                        {pt.score || 0} pts
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <LeaderboardPaginationBar
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={LEADERBOARD_PAGE_SIZE}
              itemLabel="participants"
              onPageChange={(nextPage) => setLeaderboardPage(nextPage)}
            />
          </Card>
        );
      })()}

      {/* MY SUBMISSIONS TAB */}
      {activeTab === 'submissions' && (
        <Card variant="glass" style={{ padding: 'var(--space-lg)', overflowX: 'auto' }}>
          <h2 style={{ fontSize: 'var(--text-md)', fontWeight: 700, marginBottom: 'var(--space-md)' }}>
            📜 My Submissions History
          </h2>

          {(() => {
            const battleSubmissions = mySubmissions.filter(
              (sub) => sub.battle_id === battle.id || (isVirtualPractice && problems.some((p) => p.id === sub.problem_id))
            );

            if (battleSubmissions.length === 0) {
              return <p style={{ color: 'var(--text-muted)', fontSize: 'var(--text-sm)' }}>No submissions made yet in this battle.</p>;
            }

            return (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--text-sm)' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--glass-border)', textAlign: 'left', color: 'var(--text-muted)' }}>
                    <th style={{ padding: '8px 12px' }}>Submitted At</th>
                    <th style={{ padding: '8px 12px' }}>Problem</th>
                    <th style={{ padding: '8px 12px' }}>Language</th>
                    <th style={{ padding: '8px 12px' }}>Status</th>
                    <th style={{ padding: '8px 12px' }}>Tests Passed</th>
                    <th style={{ padding: '8px 12px' }}>Exec Runtime</th>
                  </tr>
                </thead>
                <tbody>
                  {battleSubmissions.map((sub) => {
                    const subProblem = problems.find((p) => p.id === sub.problem_id);
                    const problemTitle = subProblem ? subProblem.title : 'Unknown Problem';
                    const problemIdx = problems.findIndex((p) => p.id === sub.problem_id);
                    
                    const execTimeDisplay = sub.execution_time_ms
                      ? `${sub.execution_time_ms} ms`
                      : (sub.created_at && battle?.start_time && new Date(sub.created_at) >= new Date(battle.start_time))
                      ? `+${Math.floor((new Date(sub.created_at).getTime() - new Date(battle.start_time).getTime()) / 60000)}m ${Math.floor(((new Date(sub.created_at).getTime() - new Date(battle.start_time).getTime()) % 60000) / 1000)}s`
                      : (sub.status === 'ACCEPTED' ? '< 50 ms' : 'N/A');

                    return (
                      <tr key={sub.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                        <td style={{ padding: '10px 12px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                          {new Date(sub.created_at).toLocaleString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: true
                          })}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <button
                            onClick={() => {
                              if (problemIdx !== -1) {
                                handleSelectProblem(problemIdx);
                                setActiveTab('arena');
                              }
                            }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--primary)',
                              textDecoration: 'underline',
                              cursor: 'pointer',
                              padding: 0,
                              fontWeight: 600,
                              fontSize: 'var(--text-sm)',
                              textAlign: 'left'
                            }}
                          >
                            {problemTitle}
                          </button>
                        </td>
                        <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--foreground)' }}>{sub.language}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: 'var(--radius-sm)',
                              fontSize: 'var(--text-xs)',
                              fontWeight: 700,
                              background: sub.status === 'ACCEPTED' ? 'var(--subtle-green)' : 'var(--destructive-subtle)',
                              color: sub.status === 'ACCEPTED' ? 'var(--primary)' : 'var(--destructive)',
                            }}
                          >
                            {sub.status}
                          </span>
                          {!sub.battle_id && (
                            <span
                              style={{
                                marginLeft: '8px',
                                padding: '2px 6px',
                                borderRadius: '4px',
                                fontSize: '10px',
                                fontWeight: 700,
                                background: 'var(--secondary)',
                                color: 'var(--muted-foreground)',
                                border: '1px solid var(--border)',
                              }}
                            >
                              PRACTICE
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '10px 12px', fontWeight: 600, color: 'var(--foreground)' }}>
                          {sub.passed_tests || 0} / {sub.total_tests || 0}
                        </td>
                        <td style={{ padding: '10px 12px', color: 'var(--muted-foreground)', fontWeight: 600, fontSize: 'var(--text-xs)' }}>
                          {execTimeDisplay}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            );
          })()}
        </Card>
      )}

      {/* ANALYTICS VIEW */}
      {activeTab === 'analytics' && (
        <BattleAnalyticsView
          battle={battle}
          problems={problems}
          participants={participants}
          submissions={isVirtualPractice ? mySubmissions.filter((s) => problems.some((p) => p.id === s.problem_id)) : officialSubmissions}
          currentUser={currentUser}
          isInstructor={isInstructor}
          onBack={() => setActiveTab('arena')}
        />
      )}

      <LeaveBattleConfirmModal
        isOpen={showLeaveConfirm}
        battleStatus={battle.status}
        isLeaving={isLeaving}
        error={leaveError}
        onCancel={() => {
          suppressFocusViolationUntilRef.current = Date.now() + 1000;
          setShowLeaveConfirm(false);
          setLeaveError(null);
        }}
        onConfirm={() => {
          void handleLeaveConfirmed();
        }}
      />
    </div>
  );
}
