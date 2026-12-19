'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  CheckCircle2,
  Copy,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  X,
  Code2,
  Zap,
  BookOpen,
  FilePlus,
  Loader2,
  ListChecks,
  Clock,
  Shuffle,
  Search,
  GraduationCap,
  Layers,
} from 'lucide-react';
import ProblemForm from './ProblemForm';
import McqCreatorModal from './McqCreatorModal';
import type {
  InternalCatalogCourse,
  InternalCatalogSheet,
  InternalDifficultyFilter,
  InternalItemTypeFilter,
  InternalSourceKind,
} from '../lib/internalSources';
import type { PlatformName } from '@/lib/coding-platforms/types';
import { resolveBattleParticipationMode } from '@/features/code-arena/lib/battleConfig';

type ImportedProblem = {
  id: string;
  externalKey?: string | null;
  title: string;
  platform: string;
  difficulty: string;
  rating?: number | null;
  tags: string[];
  points: number;
  sampleCount: number;
  hasStatement: boolean;
  hasConstraints: boolean;
};

type InternalBrowserItem = {
  key: string;
  origin: string;
  problemId: string | null;
  externalKey: string | null;
  title: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  itemType: 'CODING' | 'MCQ';
  selectionMode: 'single' | 'multiple' | null;
  subtitle: string | null;
  tags: string[];
  defaultPoints: number;
  preview: string;
};

export default function CreateBattleWizard({
  isInstructor,
  batches = [],
  initialBattle = null,
  onClose,
  onSuccess,
}: {
  isInstructor: boolean;
  batches?: { id: string; name: string }[];
  initialBattle?: any | null;
  onClose: () => void;
  onSuccess: (battle: any) => void;
}) {
  const isEditing = Boolean(initialBattle?.id);
  // Helper to format ISO to datetime-local value (YYYY-MM-DDTHH:MM)
  const formatDateTimeLocal = (isoString?: string) => {
    if (!isoString) return '';
    try {
      const date = new Date(isoString);
      const pad = (n: number) => n.toString().padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    } catch {
      return '';
    }
  };

  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Step 1: Basic Info
  const [title, setTitle] = useState(initialBattle?.title || 'DSA Battle #01');
  const [durationMinutes, setDurationMinutes] = useState<number>(initialBattle?.duration_minutes || 30);
  const [visibility, setVisibility] = useState<'CODE' | 'BATCH' | 'PRIVATE'>(initialBattle?.visibility || 'CODE');
  const [selectedBatchId, setSelectedBatchId] = useState<string>(initialBattle?.batch_id || batches[0]?.id || '');
  const [maxParticipants, setMaxParticipants] = useState<number>(initialBattle?.max_participants || 25);
  const initialParticipation = resolveBattleParticipationMode(initialBattle);
  const [teamMode, setTeamMode] = useState<boolean>(initialParticipation.isTeamBattle);
  const [minTeamSize, setMinTeamSize] = useState<number>(initialParticipation.minTeamSize);
  const [maxTeamSize, setMaxTeamSize] = useState<number>(initialParticipation.maxTeamSize);
  const [isScheduled, setIsScheduled] = useState<boolean>(initialBattle?.status === 'SCHEDULED' || !!initialBattle?.start_time);
  const [scheduledStartTime, setScheduledStartTime] = useState<string>(formatDateTimeLocal(initialBattle?.start_time));
  const [organizerName, setOrganizerName] = useState<string>(initialBattle?.organizer_name || '');
  const [organizerLogo, setOrganizerLogo] = useState<string>(initialBattle?.organizer_logo || '');
  const [instructorName, setInstructorName] = useState<string>(initialBattle?.instructor_name || 'Aditya Kumar Sah');
  const [instructorDesignation, setInstructorDesignation] = useState<string>(initialBattle?.instructor_designation || 'The Developer & The Coder');
  const [instructorSignature, setInstructorSignature] = useState<string>(initialBattle?.instructor_signature || '');
  const [hostMode, setHostMode] = useState<'SPECTATOR' | 'PARTICIPANT'>(
    initialBattle?.host_mode === 'PARTICIPANT' ? 'PARTICIPANT' : 'SPECTATOR'
  );
  const [scoringMode, setScoringMode] = useState<'POINTS' | 'ICPC'>(
    initialBattle?.scoring_mode === 'ICPC' ? 'ICPC' : 'POINTS'
  );
  const [icpcPenaltyMinutes, setIcpcPenaltyMinutes] = useState<number>(
    Number.isFinite(Number(initialBattle?.icpc_penalty_minutes)) ? Number(initialBattle.icpc_penalty_minutes) : 20
  );
  const initialAc = initialBattle?.anti_cheat_config || {};
  const [antiCheatEnabled, setAntiCheatEnabled] = useState<boolean>(initialAc.anti_cheat_enabled !== false);
  const [blockExternalPaste, setBlockExternalPaste] = useState<boolean>(initialAc.block_external_paste !== false);
  const [trackTabSwitches, setTrackTabSwitches] = useState<boolean>(initialAc.track_tab_switches !== false);
  const [tabSwitchThreshold, setTabSwitchThreshold] = useState<number>(
    Number(initialAc.tab_switch_threshold || 3)
  );
  const [disableAiAssistant, setDisableAiAssistant] = useState<boolean>(initialAc.disable_ai_assistant !== false);
  const [fullscreenRequired, setFullscreenRequired] = useState<boolean>(Boolean(initialAc.fullscreen_required));
  const [enableWarnings, setEnableWarnings] = useState<boolean>(initialAc.enable_warnings !== false);

  // File upload handler for organizer logo from computer system
  const handleUploadOrganizerLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(file.type)) {
      alert('Only PNG, JPG, or SVG image files are allowed.');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      alert('File size must be less than 2MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setOrganizerLogo(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  // File upload handler for instructor signature from computer system
  const handleUploadInstructorSignature = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(file.type)) {
      alert('Only PNG, JPG, or SVG signature files are allowed.');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      alert('Signature file size must be less than 2MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setInstructorSignature(event.target.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  // Step 2: Add Problems
  const [problemSource, setProblemSource] = useState<'CODEFORCES' | 'LEETCODE' | 'INTERNAL' | 'CREATE_NEW'>('CODEFORCES');
  const [platform, setPlatform] = useState<PlatformName>('CODEFORCES');
  const [problemInput, setProblemInput] = useState('');
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [previewProblem, setPreviewProblem] = useState<ImportedProblem | null>(null);
  const [previewRawData, setPreviewRawData] = useState<any | null>(null);

  // Internal Sheet / Course / Library browser state
  const [internalSourceKind, setInternalSourceKind] = useState<InternalSourceKind>('SHEET');
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogSheets, setCatalogSheets] = useState<InternalCatalogSheet[]>([]);
  const [catalogCourses, setCatalogCourses] = useState<InternalCatalogCourse[]>([]);
  const [selectedSheetId, setSelectedSheetId] = useState<string>('');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [internalDifficulty, setInternalDifficulty] = useState<InternalDifficultyFilter>('ALL');
  const [internalItemType, setInternalItemType] = useState<InternalItemTypeFilter>('ALL');
  const [internalSearch, setInternalSearch] = useState<string>('');
  const [internalItems, setInternalItems] = useState<InternalBrowserItem[]>([]);
  const [internalTotalCount, setInternalTotalCount] = useState<number>(0);
  const [internalHasMore, setInternalHasMore] = useState<boolean>(false);
  const [loadingInternal, setLoadingInternal] = useState(false);
  const [loadingMoreInternal, setLoadingMoreInternal] = useState(false);
  const [selectedInternalKeys, setSelectedInternalKeys] = useState<string[]>([]);
  const [randomCount, setRandomCount] = useState<number>(5);
  const [internalPointsOverride, setInternalPointsOverride] = useState<string>('');
  const [pickingInternal, setPickingInternal] = useState(false);
  const [internalFeedback, setInternalFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Nested Create Internal Problem Modal
  const [showNestedCreateModal, setShowNestedCreateModal] = useState(false);
  const [showMcqCreatorModal, setShowMcqCreatorModal] = useState(false);

  const [addedProblems, setAddedProblems] = useState<ImportedProblem[]>([]);
  const [creating, setCreating] = useState(false);
  const [createdBattle, setCreatedBattle] = useState<any | null>(initialBattle);

  // Populate initial battle problems if editing
  useEffect(() => {
    if (!initialBattle?.id) return;

    let isMounted = true;

    // Helper to format problems from battle response
    const formatProblems = (rawProblems: any[]) => {
      const sorted = [...rawProblems].sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0));
      return sorted.map((bp: any) => {
        const p = bp.coding_problems || {};
        return {
          id: p.id || bp.problem_id,
          title: p.title || 'Coding Problem',
          platform: p.source_type || 'INTERNAL',
          difficulty: p.difficulty || 'MEDIUM',
          tags: p.tags || [],
          points: bp.points || 100,
          sampleCount: 1,
          hasStatement: true,
          hasConstraints: true,
        };
      });
    };

    // If initialBattle already has full joined coding_problems array
    if (
      Array.isArray(initialBattle.coding_battle_problems) &&
      initialBattle.coding_battle_problems.length > 0 &&
      initialBattle.coding_battle_problems[0]?.coding_problems?.id
    ) {
      setAddedProblems(formatProblems(initialBattle.coding_battle_problems));
    } else {
      // Otherwise fetch full details from API endpoint
      fetch(`/api/coding/battles/${initialBattle.id}`)
        .then((res) => res.json())
        .then((json) => {
          if (json.success && json.data?.coding_battle_problems && isMounted) {
            setAddedProblems(formatProblems(json.data.coding_battle_problems));
          }
        })
        .catch((err) => console.error('Failed to load battle problems:', err));
    }

    return () => {
      isMounted = false;
    };
  }, [initialBattle]);

  // Fetch Sheet & Course catalog once when Internal tab opens
  useEffect(() => {
    if (problemSource !== 'INTERNAL' || catalogLoaded) return;
    let isMounted = true;
    setLoadingCatalog(true);
    fetch('/api/coding/battles/internal-sources?mode=catalog')
      .then((res) => res.json())
      .then((json) => {
        if (!isMounted) return;
        if (json?.success && json.data) {
          const sheets: InternalCatalogSheet[] = json.data.sheets || [];
          const courses: InternalCatalogCourse[] = json.data.courses || [];
          setCatalogSheets(sheets);
          setCatalogCourses(courses);
          if (sheets.length > 0 && !selectedSheetId) {
            setSelectedSheetId(sheets[0].id);
          } else if (sheets.length === 0 && courses.length > 0) {
            setInternalSourceKind('COURSE');
            setSelectedCourseId(courses[0].id);
          } else if (sheets.length === 0 && courses.length === 0) {
            setInternalSourceKind('ALL');
          }
          if (courses.length > 0 && !selectedCourseId) {
            setSelectedCourseId(courses[0].id);
          }
          setCatalogLoaded(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setLoadingCatalog(false);
      });
    return () => {
      isMounted = false;
    };
  }, [problemSource, catalogLoaded, selectedSheetId, selectedCourseId]);

  const activeInternalSourceId =
    internalSourceKind === 'SHEET'
      ? selectedSheetId
      : internalSourceKind === 'COURSE'
      ? selectedCourseId
      : '';

  // Fetch filtered items whenever Internal source/filter/search changes
  useEffect(() => {
    if (problemSource !== 'INTERNAL' || !catalogLoaded) return;
    if (internalSourceKind === 'SHEET' && !selectedSheetId) return;
    if (internalSourceKind === 'COURSE' && !selectedCourseId) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoadingInternal(true);
      setSelectedInternalKeys([]);
      try {
        const params = new URLSearchParams({
          mode: 'items',
          sourceKind: internalSourceKind,
          difficulty: internalDifficulty,
          itemType: internalItemType,
          offset: '0',
          limit: '60',
        });
        if (activeInternalSourceId) params.set('sourceId', activeInternalSourceId);
        if (internalSearch.trim()) params.set('q', internalSearch.trim());

        const res = await fetch(`/api/coding/battles/internal-sources?${params.toString()}`);
        const json = await res.json();
        if (cancelled) return;
        if (res.ok && json?.success && json.data) {
          setInternalItems(json.data.items || []);
          setInternalTotalCount(Number(json.data.totalCount || 0));
          setInternalHasMore(Boolean(json.data.hasMore));
        } else {
          setInternalItems([]);
          setInternalTotalCount(0);
          setInternalHasMore(false);
        }
      } catch {
        if (!cancelled) {
          setInternalItems([]);
          setInternalTotalCount(0);
          setInternalHasMore(false);
        }
      } finally {
        if (!cancelled) setLoadingInternal(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    problemSource,
    catalogLoaded,
    internalSourceKind,
    selectedSheetId,
    selectedCourseId,
    activeInternalSourceId,
    internalDifficulty,
    internalItemType,
    internalSearch,
  ]);

  const handleLoadMoreInternal = async () => {
    if (loadingMoreInternal || !internalHasMore) return;
    setLoadingMoreInternal(true);
    try {
      const params = new URLSearchParams({
        mode: 'items',
        sourceKind: internalSourceKind,
        difficulty: internalDifficulty,
        itemType: internalItemType,
        offset: String(internalItems.length),
        limit: '60',
      });
      if (activeInternalSourceId) params.set('sourceId', activeInternalSourceId);
      if (internalSearch.trim()) params.set('q', internalSearch.trim());

      const res = await fetch(`/api/coding/battles/internal-sources?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json?.success && json.data) {
        setInternalItems((prev) => [...prev, ...(json.data.items || [])]);
        setInternalTotalCount(Number(json.data.totalCount || 0));
        setInternalHasMore(Boolean(json.data.hasMore));
      }
    } finally {
      setLoadingMoreInternal(false);
    }
  };

  const addedIdSet = new Set(addedProblems.map((p) => p.id));
  const addedExternalKeySet = new Set(
    addedProblems.map((p) => p.externalKey).filter((k): k is string => Boolean(k))
  );

  const isInternalItemAdded = (item: InternalBrowserItem) =>
    Boolean(
      (item.problemId && addedIdSet.has(item.problemId)) ||
        (item.externalKey && addedExternalKeySet.has(item.externalKey))
    );

  const toggleInternalKey = (key: string) => {
    setSelectedInternalKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSelectAllVisibleInternal = () => {
    const selectable = internalItems.filter((item) => !isInternalItemAdded(item)).map((item) => item.key);
    setSelectedInternalKeys(selectable);
  };

  const submitInternalSelection = async (action: 'random' | 'select') => {
    if (action === 'select' && selectedInternalKeys.length === 0) return;
    setPickingInternal(true);
    setInternalFeedback(null);
    try {
      const parsedPts = Number(internalPointsOverride);
      const res = await fetch('/api/coding/battles/internal-sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          sourceKind: internalSourceKind,
          sourceId: activeInternalSourceId || null,
          difficulty: internalDifficulty,
          itemType: internalItemType,
          q: internalSearch.trim(),
          count: randomCount,
          selectedKeys: action === 'select' ? selectedInternalKeys : undefined,
          excludeProblemIds: addedProblems.map((p) => p.id),
          pointsOverride:
            internalPointsOverride.trim() && Number.isFinite(parsedPts) && parsedPts >= 1
              ? Math.round(parsedPts)
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error?.message || 'Failed to add internal questions.');
      }

      const incoming: ImportedProblem[] = (json.data?.added || []).map((p: any) => ({
        id: p.id,
        externalKey: p.externalKey || null,
        title: p.title,
        platform: p.platform || 'INTERNAL',
        difficulty: p.difficulty || 'EASY',
        tags: p.tags || [],
        points: p.points || 50,
        sampleCount: p.sampleCount || 1,
        hasStatement: Boolean(p.hasStatement),
        hasConstraints: Boolean(p.hasConstraints),
      }));

      setAddedProblems((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const uniqueIncoming = incoming.filter((item) => !seen.has(item.id));
        return [...prev, ...uniqueIncoming];
      });
      setSelectedInternalKeys([]);
      setInternalFeedback({
        type: 'success',
        message: `Added ${incoming.length} question${incoming.length === 1 ? '' : 's'} to battle.`,
      });
    } catch (err: any) {
      setInternalFeedback({
        type: 'error',
        message: err?.message || 'Failed to add selected questions.',
      });
    } finally {
      setPickingInternal(false);
    }
  };

  // Handle Fetch External Problem
  const handleFetchProblem = async () => {
    if (!problemInput.trim()) return;
    setFetching(true);
    setFetchError(null);
    setPreviewProblem(null);
    setPreviewRawData(null);

    try {
      const res = await fetch('/api/coding/problems/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: problemInput.trim(),
          platform: problemSource === 'LEETCODE' ? 'LEETCODE' : 'CODEFORCES',
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Could not fetch this problem.');
      }

      const p = json.data.problem;
      const testCases = json.data.testCases || [];

      const parsed: ImportedProblem = {
        id: p.id,
        title: p.title,
        platform: p.source_type || platform,
        difficulty: p.difficulty,
        rating: p.external_platform === 'CODEFORCES' ? 800 : null,
        tags: p.tags || [],
        points: 100,
        sampleCount: testCases.length,
        hasStatement: Boolean(p.description),
        hasConstraints: Boolean(p.constraints),
      };

      setPreviewProblem(parsed);
      setPreviewRawData(p);
    } catch (err: any) {
      setFetchError(err.message || 'Could not fetch this problem. Check problem ID or URL.');
    } finally {
      setFetching(false);
    }
  };

  const handleAddPreviewToBattle = () => {
    if (!previewProblem) return;
    if (addedProblems.some((item) => item.id === previewProblem.id)) {
      alert('This problem is already added to the battle.');
      return;
    }
    setAddedProblems([...addedProblems, previewProblem]);
    setPreviewProblem(null);
    setPreviewRawData(null);
    setProblemInput('');
  };

  // Called when nested ProblemForm finishes creating a problem
  const handleNestedProblemCreated = (newProblem: any) => {
    if (!newProblem?.id) return;
    const formatted: ImportedProblem = {
      id: newProblem.id,
      title: newProblem.title,
      platform: newProblem.source_type || 'INTERNAL',
      difficulty: newProblem.difficulty || 'EASY',
      tags: newProblem.tags || [],
      points: 100,
      sampleCount: 1,
      hasStatement: true,
      hasConstraints: true,
    };

    setAddedProblems((prev) => [...prev, formatted]);
    setShowNestedCreateModal(false);
  };

  // Called when MCQ creator finishes creating an MCQ question
  const handleMcqCreated = (newProblem: any, defaultPoints: number) => {
    if (!newProblem?.id) return;
    const isMulti =
      newProblem?.mcqConfig?.selectionMode === 'multiple' ||
      newProblem?.supported_languages?.includes('mcq_multi');
    const formatted: ImportedProblem = {
      id: newProblem.id,
      title: newProblem.title,
      platform: isMulti ? 'MCQ (Multi)' : 'MCQ (Single)',
      difficulty: newProblem.difficulty || 'EASY',
      tags: newProblem.tags || ['mcq'],
      points: defaultPoints || 50,
      sampleCount: 1,
      hasStatement: true,
      hasConstraints: true,
    };

    setAddedProblems((prev) => [...prev, formatted]);
    setShowMcqCreatorModal(false);
  };

  const handleRemoveProblem = (idx: number) => {
    setAddedProblems(addedProblems.filter((_, i) => i !== idx));
  };

  const handleMoveProblem = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= addedProblems.length) return;
    const copy = [...addedProblems];
    const item = copy[idx];
    copy[idx] = copy[targetIdx];
    copy[targetIdx] = item;
    setAddedProblems(copy);
  };

  const handlePointsChange = (idx: number, pts: number) => {
    const copy = [...addedProblems];
    copy[idx].points = pts;
    setAddedProblems(copy);
  };

  // Submit Battle Creation or Update
  const handleSaveBattle = async () => {
    if (!title.trim()) {
      alert('Please enter a battle name.');
      return;
    }
    if (!Number.isInteger(Number(durationMinutes)) || Number(durationMinutes) < 1 || Number(durationMinutes) > 1440) {
      alert('Duration must be between 1 and 1440 minutes.');
      return;
    }
    if (addedProblems.length === 0) {
      alert('Please add at least one problem to the battle.');
      return;
    }

    if (isScheduled) {
      if (!scheduledStartTime) {
        alert('Please choose a scheduled start date and time.');
        return;
      }
      const parsedStart = new Date(scheduledStartTime);
      if (Number.isNaN(parsedStart.getTime())) {
        alert('Please enter a valid scheduled date and time.');
        return;
      }
    }

    setCreating(true);
    try {
      const endpoint = isEditing ? `/api/coding/battles/${initialBattle.id}` : '/api/coding/battles';
      const method = isEditing ? 'PATCH' : 'POST';
      // Convert browser-local datetime-local input to exact UTC ISO on client so IST/server timezone skew never occurs
      const scheduledStartTimeIso =
        isScheduled && scheduledStartTime
          ? new Date(scheduledStartTime).toISOString()
          : null;

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          durationMinutes,
          batchId: isInstructor && visibility === 'BATCH' ? selectedBatchId : null,
          visibility,
          problems: addedProblems.map((p) => ({ id: p.id, points: p.points })),
          maxParticipants,
          teamMode,
          minTeamSize: teamMode ? Math.max(1, Math.min(minTeamSize, Math.max(2, maxTeamSize))) : 1,
          maxTeamSize: teamMode ? Math.max(2, maxTeamSize) : 1,
          scheduledStartTime: scheduledStartTimeIso,
          organizerName: organizerName.trim() || null,
          organizerLogo: organizerLogo.trim() || null,
          instructorName: instructorName.trim() || null,
          instructorDesignation: instructorDesignation.trim() || null,
          instructorSignature: instructorSignature.trim() || null,
          hostMode,
          scoringMode,
          icpcPenaltyMinutes,
          antiCheatConfig: {
            anti_cheat_enabled: antiCheatEnabled,
            block_external_paste: antiCheatEnabled && blockExternalPaste,
            track_tab_switches: antiCheatEnabled && trackTabSwitches,
            tab_switch_threshold: tabSwitchThreshold,
            disable_ai_assistant: disableAiAssistant,
            fullscreen_required: antiCheatEnabled && fullscreenRequired,
            enable_warnings: antiCheatEnabled && enableWarnings,
          },
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || 'Failed to save battle.');
      }

      setCreatedBattle(json.data);
      setStep(3);
      onSuccess(json.data);
    } catch (err: any) {
      alert(err.message || 'Battle save failed.');
    } finally {
      setCreating(false);
    }
  };

  const wizardContent = (
    <>
      <div
        className="modal-backdrop"
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.8)',
          zIndex: 2000000,
          display: 'grid',
          placeItems: 'center',
          padding: '10px',
          backdropFilter: 'blur(4px)',
        }}
      >
        <Card
          variant="glass"
          style={{
            maxWidth: '660px',
            width: '100%',
            maxHeight: 'calc(100dvh - 20px)',
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 'var(--radius-lg)',
            overflow: 'hidden',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--glass-border)',
            padding: 0,
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--glass-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'rgba(255,255,255,0.02)',
            }}
          >
            <div>
              <h2 style={{ fontSize: 'var(--text-xl)', fontWeight: 700, margin: 0 }} className="text-gradient">
                {step === 3 ? '🎉 Battle Ready!' : isEditing ? 'Edit Coding Battle' : 'Create Coding Battle'}
              </h2>
              <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', margin: 0 }}>
                {isInstructor ? 'Faculty Battle Setup' : 'Student Battle Setup'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
            >
              <X size={20} />
            </button>
          </div>

          {/* Body Container (Scrollable) */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
            {/* STEP 1: Basic Info */}
            {step === 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Battle Name</label>
                  <input
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--glass-border)',
                      color: 'var(--text-main)',
                      fontSize: 'var(--text-sm)',
                      outline: 'none',
                    }}
                    value={title}
                    placeholder="e.g. DSA Battle #01"
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>

                {/* Competitive Scoring Mode & Creator Host Mode */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', padding: '10px 12px', borderRadius: '10px', background: 'var(--subtle-green)', border: '1px solid var(--border)' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 700, marginBottom: '6px', color: 'var(--neon-cyan)' }}>
                      Scoring &amp; Ranking Rule
                    </label>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <Button type="button" size="sm" variant={scoringMode === 'POINTS' ? 'primary' : 'secondary'} onClick={() => setScoringMode('POINTS')}>
                        Points-Based
                      </Button>
                      <Button type="button" size="sm" variant={scoringMode === 'ICPC' ? 'primary' : 'secondary'} onClick={() => setScoringMode('ICPC')}>
                        ICPC Penalty
                      </Button>
                    </div>
                    {scoringMode === 'ICPC' && (
                      <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Wrong Penalty (min):</span>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={icpcPenaltyMinutes}
                          onChange={(e) => setIcpcPenaltyMinutes(Math.max(0, Math.min(120, Number(e.target.value || 0))))}
                          style={{ width: '64px', padding: '4px 8px', borderRadius: '6px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)', fontSize: '12px' }}
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 700, marginBottom: '6px', color: '#fbbf24' }}>
                      Creator Host Mode
                    </label>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <Button type="button" size="sm" variant={hostMode === 'SPECTATOR' ? 'primary' : 'secondary'} onClick={() => setHostMode('SPECTATOR')}>
                        Host Dashboard
                      </Button>
                      <Button type="button" size="sm" variant={hostMode === 'PARTICIPANT' ? 'primary' : 'secondary'} onClick={() => setHostMode('PARTICIPANT')}>
                        Opt-in Participant
                      </Button>
                    </div>
                    <span style={{ display: 'block', marginTop: '6px', fontSize: '10px', color: 'var(--text-muted)' }}>
                      {hostMode === 'SPECTATOR'
                        ? 'Default: Manage contest from Host Dashboard without affecting leaderboard.'
                        : 'Optional: Allows host to also join separately as a competitor.'}
                    </span>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                      <Clock size={12} style={{ display: 'inline', marginRight: '4px', verticalAlign: '-1px' }} />
                      Duration (1–1440 min, &lt; 15m allowed)
                    </label>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--neon-cyan)' }}>
                      {durationMinutes} min
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                    {[5, 10, 15, 30, 45, 60, 90].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDurationMinutes(preset)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: '9999px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          background: durationMinutes === preset ? 'var(--subtle-green)' : 'var(--card)',
                          border: durationMinutes === preset ? '1px solid var(--primary)' : '1px solid var(--border)',
                          color: durationMinutes === preset ? 'var(--primary)' : 'var(--muted-foreground)',
                        }}
                      >
                        {preset < 60 ? `${preset}m` : `${preset / 60}h${preset % 60 ? ` ${preset % 60}m` : ''}`}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      placeholder="Custom minutes (e.g. 3, 5, 10)"
                      style={{
                        flex: 1,
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--glass-border)',
                        color: 'var(--text-main)',
                        fontSize: 'var(--text-sm)',
                        outline: 'none',
                      }}
                      value={durationMinutes || ''}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        setDurationMinutes(Number.isFinite(raw) ? Math.min(1440, Math.max(0, raw)) : 0);
                      }}
                    />
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      minutes
                    </span>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
                    Participants / Access
                  </label>
                  {isInstructor ? (
                    <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
                      <Button
                        type="button"
                        variant={visibility === 'BATCH' ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setVisibility('BATCH')}
                      >
                        My Batch
                      </Button>
                      <Button
                        type="button"
                        variant={visibility === 'CODE' ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setVisibility('CODE')}
                      >
                        Anyone with Battle Code
                      </Button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
                      <Button
                        type="button"
                        variant={visibility === 'CODE' ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setVisibility('CODE')}
                      >
                        Anyone with Battle Code
                      </Button>
                      <Button
                        type="button"
                        variant={visibility === 'PRIVATE' ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => setVisibility('PRIVATE')}
                      >
                        Private (Invite Only)
                      </Button>
                    </div>
                  )}
                </div>

                {isInstructor && visibility === 'BATCH' && batches.length > 0 && (
                  <div>
                    <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Select Batch</label>
                    <select
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--glass-border)',
                        color: 'var(--text-main)',
                        fontSize: 'var(--text-sm)',
                        outline: 'none',
                      }}
                      value={selectedBatchId}
                      onChange={(e) => setSelectedBatchId(e.target.value)}
                    >
                      {batches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>Max Participants Limit</label>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {[25, 50, 100, 200].map((cap) => (
                        <button
                          key={cap}
                          type="button"
                          onClick={() => setMaxParticipants(cap)}
                          style={{
                            padding: '2px 8px',
                            borderRadius: '9999px',
                            fontSize: '10px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: maxParticipants === cap ? 'var(--subtle-green)' : 'var(--card)',
                            border: maxParticipants === cap ? '1px solid var(--primary)' : '1px solid var(--border)',
                            color: maxParticipants === cap ? 'var(--primary)' : 'var(--muted-foreground)',
                          }}
                        >
                          {cap}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--bg-card)',
                      border: '1px solid var(--glass-border)',
                      color: 'var(--text-main)',
                      fontSize: 'var(--text-sm)',
                      outline: 'none',
                    }}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '4px 0' }}>
                  <input
                    type="checkbox"
                    id="team-mode-checkbox"
                    checked={teamMode}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setTeamMode(enabled);
                      if (enabled) {
                        setMaxTeamSize((prev) => Math.max(2, prev || 4));
                        setMinTeamSize((prev) => Math.max(1, prev || 1));
                      } else {
                        setMinTeamSize(1);
                        setMaxTeamSize(1);
                      }
                    }}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--primary)', cursor: 'pointer' }}
                  />
                  <label htmlFor="team-mode-checkbox" style={{ fontSize: 'var(--text-xs)', fontWeight: 600, cursor: 'pointer', userSelect: 'none' }}>
                    Enable Team Play Mode (Students join as teams)
                  </label>
                </div>

                {teamMode && (
                  <div style={{ display: 'flex', gap: 'var(--space-md)', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Min Team Members</label>
                      <input
                        type="number"
                        min={1}
                        style={{
                          width: '100%',
                          minWidth: 0,
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--input)',
                          border: '1px solid var(--border)',
                          color: 'var(--foreground)',
                          fontSize: 'var(--text-sm)',
                          outline: 'none',
                        }}
                        value={minTeamSize}
                        onChange={(e) => {
                          const nextMin = Math.max(1, Number(e.target.value) || 1);
                          setMinTeamSize(nextMin);
                          if (nextMin > maxTeamSize) {
                            setMaxTeamSize(Math.max(2, nextMin));
                          }
                        }}
                      />
                    </div>
                    <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Max Team Members</label>
                      <input
                        type="number"
                        min={Math.max(2, minTeamSize)}
                        style={{
                          width: '100%',
                          minWidth: 0,
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--input)',
                          border: '1px solid var(--border)',
                          color: 'var(--foreground)',
                          fontSize: 'var(--text-sm)',
                          outline: 'none',
                        }}
                        value={maxTeamSize}
                        onChange={(e) => {
                          const nextMax = Math.max(2, Number(e.target.value) || 2);
                          setMaxTeamSize(nextMax);
                          if (minTeamSize > nextMax) {
                            setMinTeamSize(nextMax);
                          }
                        }}
                      />
                    </div>
                  </div>
                )}

                 <div style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: '4px 0' }}>
                  <input
                    type="checkbox"
                    id="schedule-battle-checkbox"
                    checked={isScheduled}
                    onChange={(e) => {
                      setIsScheduled(e.target.checked);
                      if (!e.target.checked) setScheduledStartTime('');
                    }}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--neon-cyan)', cursor: 'pointer' }}
                  />
                  <label htmlFor="schedule-battle-checkbox" style={{ fontSize: 'var(--text-xs)', fontWeight: 600, cursor: 'pointer', userSelect: 'none' }}>
                    Schedule Battle for Later Date/Time (Calendar Picker)
                  </label>
                </div>

                {isScheduled && (
                  <div>
                    <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Upcoming Date & Start Time</label>
                    <input
                      type="datetime-local"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--glass-border)',
                        color: 'var(--text-main)',
                        fontSize: 'var(--text-sm)',
                        outline: 'none',
                      }}
                      value={scheduledStartTime}
                      onChange={(e) => setScheduledStartTime(e.target.value)}
                      required
                    />
                  </div>
                )}

                {/* Configurable Anti-Cheat & Integrity Controls */}
                <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: 'var(--space-md)', marginTop: '4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                    <h4 style={{ fontSize: 'var(--text-xs)', fontWeight: 700, margin: 0, textTransform: 'uppercase', color: '#f43f5e' }}>
                      🛡️ Anti-Cheat &amp; Contest Integrity Settings
                    </h4>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={antiCheatEnabled}
                        onChange={(e) => setAntiCheatEnabled(e.target.checked)}
                        style={{ accentColor: '#f43f5e' }}
                      />
                      Enable Anti-Cheat
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input type="checkbox" checked={disableAiAssistant} onChange={(e) => setDisableAiAssistant(e.target.checked)} style={{ accentColor: 'var(--neon-cyan)' }} />
                      Disable Debuggerzz AI During Live Battle
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: antiCheatEnabled ? 'pointer' : 'not-allowed', opacity: antiCheatEnabled ? 1 : 0.5 }}>
                      <input type="checkbox" disabled={!antiCheatEnabled} checked={blockExternalPaste} onChange={(e) => setBlockExternalPaste(e.target.checked)} style={{ accentColor: 'var(--neon-cyan)' }} />
                      Block External Copy/Paste
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: antiCheatEnabled ? 'pointer' : 'not-allowed', opacity: antiCheatEnabled ? 1 : 0.5 }}>
                      <input type="checkbox" disabled={!antiCheatEnabled} checked={trackTabSwitches} onChange={(e) => setTrackTabSwitches(e.target.checked)} style={{ accentColor: 'var(--neon-cyan)' }} />
                      Track Tab / Focus Switches
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: antiCheatEnabled ? 'pointer' : 'not-allowed', opacity: antiCheatEnabled ? 1 : 0.5 }}>
                      <input type="checkbox" disabled={!antiCheatEnabled} checked={fullscreenRequired} onChange={(e) => setFullscreenRequired(e.target.checked)} style={{ accentColor: 'var(--neon-cyan)' }} />
                      Require Fullscreen Monitoring
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: antiCheatEnabled ? 'pointer' : 'not-allowed', opacity: antiCheatEnabled ? 1 : 0.5 }}>
                      <input type="checkbox" disabled={!antiCheatEnabled} checked={enableWarnings} onChange={(e) => setEnableWarnings(e.target.checked)} style={{ accentColor: 'var(--neon-cyan)' }} />
                      Live Warning Banners &amp; Logging
                    </label>
                    {antiCheatEnabled && trackTabSwitches && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span>Flag Threshold:</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={tabSwitchThreshold}
                          onChange={(e) => setTabSwitchThreshold(Math.max(1, Math.min(20, Number(e.target.value || 3))))}
                          style={{ width: '56px', padding: '4px 6px', borderRadius: '6px', background: 'var(--bg-card)', border: '1px solid var(--glass-border)', color: 'var(--text-main)' }}
                        />
                        <span>events</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Institution & Certificate Branding */}
                <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: 'var(--space-md)', marginTop: '8px' }}>
                  <h4 style={{ fontSize: 'var(--text-xs)', fontWeight: 700, margin: '0 0 10px 0', textTransform: 'uppercase', color: 'var(--neon-cyan)' }}>
                    🏢 Certificate & Institution Branding (Optional)
                  </h4>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Organizer / Institution Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Debuggerzz / BCE Bhagalpur Code Arena"
                        style={{
                          width: '100%',
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--glass-border)',
                          color: 'var(--text-main)',
                          fontSize: 'var(--text-sm)',
                          outline: 'none',
                        }}
                        value={organizerName}
                        onChange={(e) => setOrganizerName(e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '4px' }}>
                        Partner / Other Logo (Top-Right of Certificate - PNG, JPG, SVG)
                      </label>
                      <span style={{ display: 'block', fontSize: '10px', color: 'var(--primary)', marginBottom: '6px' }}>
                        Debuggerzz logo stays permanently anchored on the Top-Left of every certificate.
                      </span>
                      
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {organizerLogo && (
                          <div style={{ position: 'relative', width: '48px', height: '48px', borderRadius: '8px', background: '#040711', border: '1px solid var(--glass-border)', display: 'grid', placeItems: 'center', overflow: 'hidden', flexShrink: 0 }}>
                            <img src={organizerLogo} alt="Uploaded Logo" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                            <button
                              type="button"
                              onClick={() => setOrganizerLogo('')}
                              style={{
                                position: 'absolute', top: '2px', right: '2px',
                                background: 'rgba(239,68,68,0.8)', border: 'none',
                                borderRadius: '50%', width: '16px', height: '16px',
                                color: 'white', cursor: 'pointer', display: 'grid', placeItems: 'center',
                                fontSize: '10px'
                              }}
                              title="Remove logo"
                            >
                              ×
                            </button>
                          </div>
                        )}

                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <label style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 16px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--subtle-green)',
                            border: '1px solid var(--border)',
                            color: 'var(--primary)',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            width: 'fit-content',
                          }}>
                            📁 Choose Logo File from Computer
                            <input
                              type="file"
                              accept="image/png, image/jpeg, image/svg+xml"
                              onChange={handleUploadOrganizerLogo}
                              style={{ display: 'none' }}
                            />
                          </label>
                          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            Select PNG, JPG, or SVG file from your computer system (Max 2MB)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Instructor / Signatory Details */}
                    <div>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Instructor / Signatory Name</label>
                      <input
                        type="text"
                        placeholder="e.g. Aditya Kumar Sah"
                        style={{
                          width: '100%',
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--glass-border)',
                          color: 'var(--text-main)',
                          fontSize: 'var(--text-sm)',
                          outline: 'none',
                        }}
                        value={instructorName}
                        onChange={(e) => setInstructorName(e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>Instructor Designation</label>
                      <input
                        type="text"
                        placeholder="e.g. Head of Department - Computer Science"
                        style={{
                          width: '100%',
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--glass-border)',
                          color: 'var(--text-main)',
                          fontSize: 'var(--text-sm)',
                          outline: 'none',
                        }}
                        value={instructorDesignation}
                        onChange={(e) => setInstructorDesignation(e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
                        Instructor Signature (Upload PNG, JPG, SVG Image File)
                      </label>
                      
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                        {instructorSignature && (
                          <div style={{ position: 'relative', width: '90px', height: '40px', borderRadius: '6px', background: '#ffffff', border: '1px solid var(--glass-border)', display: 'grid', placeItems: 'center', overflow: 'hidden', flexShrink: 0 }}>
                            <img src={instructorSignature} alt="Uploaded Signature" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                            <button
                              type="button"
                              onClick={() => setInstructorSignature('')}
                              style={{
                                position: 'absolute', top: '2px', right: '2px',
                                background: 'rgba(239,68,68,0.8)', border: 'none',
                                borderRadius: '50%', width: '16px', height: '16px',
                                color: 'white', cursor: 'pointer', display: 'grid', placeItems: 'center',
                                fontSize: '10px'
                              }}
                              title="Remove signature"
                            >
                              ×
                            </button>
                          </div>
                        )}

                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <label style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '8px 16px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--subtle-green)',
                            border: '1px solid var(--border)',
                            color: 'var(--primary)',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            width: 'fit-content',
                          }}>
                            ✍️ Upload Signature File
                            <input
                              type="file"
                              accept="image/png, image/jpeg, image/svg+xml"
                              onChange={handleUploadInstructorSignature}
                              style={{ display: 'none' }}
                            />
                          </label>
                          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            Upload transparent signature image file (Max 2MB)
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-md)' }}>
                  <Button
                    onClick={() => {
                      if (!Number.isInteger(Number(durationMinutes)) || Number(durationMinutes) < 1 || Number(durationMinutes) > 1440) {
                        alert('Please enter a valid duration between 1 and 1440 minutes.');
                        return;
                      }
                      setStep(2);
                    }}
                  >
                    Next → Add Problems
                  </Button>
                </div>
              </div>
            )}

            {/* STEP 2: Add Problems */}
            {step === 2 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
                <div>
                  <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '8px' }}>
                    + Add Problem Source
                  </label>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <Button
                      type="button"
                      size="sm"
                      variant={problemSource === 'CODEFORCES' ? 'primary' : 'secondary'}
                      onClick={() => setProblemSource('CODEFORCES')}
                    >
                      <Code2 size={14} /> Codeforces
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={problemSource === 'LEETCODE' ? 'primary' : 'secondary'}
                      onClick={() => setProblemSource('LEETCODE')}
                    >
                      <Zap size={14} /> LeetCode
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={problemSource === 'INTERNAL' ? 'primary' : 'secondary'}
                      onClick={() => setProblemSource('INTERNAL')}
                    >
                      <BookOpen size={14} /> Internal
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      style={{ border: '1px dashed var(--neon-cyan)', color: 'var(--neon-cyan)' }}
                      onClick={() => setShowNestedCreateModal(true)}
                    >
                      <FilePlus size={14} /> + Create New Internal
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      style={{ border: '1px dashed var(--primary)', color: 'var(--primary)', background: 'var(--subtle-green)' }}
                      onClick={() => setShowMcqCreatorModal(true)}
                    >
                      <ListChecks size={14} /> + Create MCQ
                    </Button>
                  </div>
                </div>

                {/* External Import Form (Codeforces / LeetCode) */}
                {(problemSource === 'CODEFORCES' || problemSource === 'LEETCODE') && (
                  <div>
                    <label style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '6px' }}>
                      {problemSource} Problem ID or URL
                    </label>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <input
                        style={{
                          flex: '1 1 200px',
                          minWidth: 0,
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--glass-border)',
                          color: 'var(--text-main)',
                          fontSize: 'var(--text-sm)',
                          outline: 'none',
                        }}
                        placeholder={
                          problemSource === 'CODEFORCES'
                            ? 'e.g. 4A or https://codeforces.com/problemset/problem/4/A'
                            : 'e.g. 1 or two-sum or https://leetcode.com/problems/two-sum/'
                        }
                        value={problemInput}
                        onChange={(e) => setProblemInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleFetchProblem();
                        }}
                      />
                      <Button type="button" onClick={handleFetchProblem} isLoading={fetching}>
                        {fetching ? 'Fetching...' : 'Fetch'}
                      </Button>
                    </div>
                    {fetchError && <p style={{ color: '#f87171', fontSize: 'var(--text-xs)', marginTop: '6px' }}>{fetchError}</p>}
                  </div>
                )}

                {/* Internal Sheet / Course / Library Picker */}
                {problemSource === 'INTERNAL' && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      padding: '12px',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--secondary)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    {/* Source Kind Switcher */}
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <Button
                        type="button"
                        size="sm"
                        variant={internalSourceKind === 'SHEET' ? 'primary' : 'secondary'}
                        onClick={() => {
                          setInternalSourceKind('SHEET');
                          setInternalFeedback(null);
                        }}
                      >
                        <Layers size={14} /> Coding Sheets ({catalogSheets.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={internalSourceKind === 'COURSE' ? 'primary' : 'secondary'}
                        onClick={() => {
                          setInternalSourceKind('COURSE');
                          setInternalFeedback(null);
                        }}
                      >
                        <GraduationCap size={14} /> Courses ({catalogCourses.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={internalSourceKind === 'ALL' ? 'primary' : 'secondary'}
                        onClick={() => {
                          setInternalSourceKind('ALL');
                          setInternalFeedback(null);
                        }}
                      >
                        <BookOpen size={14} /> All Problems
                      </Button>
                    </div>

                    {/* Specific Sheet or Course Selector */}
                    {loadingCatalog ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                        <Loader2 size={14} className="animate-spin" /> Loading available sheets & courses...
                      </div>
                    ) : (
                      <>
                        {internalSourceKind === 'SHEET' && (
                          <div>
                            <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>
                              Choose Coding / Prep Sheet
                            </label>
                            {catalogSheets.length === 0 ? (
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>No coding sheets available.</div>
                            ) : (
                              <select
                                style={{
                                  width: '100%',
                                  padding: '9px 12px',
                                  borderRadius: 'var(--radius-sm)',
                                  background: 'var(--bg-card)',
                                  border: '1px solid var(--glass-border)',
                                  color: 'var(--text-main)',
                                  fontSize: 'var(--text-sm)',
                                  outline: 'none',
                                }}
                                value={selectedSheetId}
                                onChange={(e) => {
                                  setSelectedSheetId(e.target.value);
                                  setInternalFeedback(null);
                                }}
                              >
                                {catalogSheets.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.title} ({s.sheetType}
                                    {typeof s.itemCount === 'number' ? ` • ${s.itemCount} items` : ''})
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}

                        {internalSourceKind === 'COURSE' && (
                          <div>
                            <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '4px' }}>
                              Choose Course Question Bank
                            </label>
                            {catalogCourses.length === 0 ? (
                              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>No course MCQs found yet.</div>
                            ) : (
                              <select
                                style={{
                                  width: '100%',
                                  padding: '9px 12px',
                                  borderRadius: 'var(--radius-sm)',
                                  background: 'var(--bg-card)',
                                  border: '1px solid var(--glass-border)',
                                  color: 'var(--text-main)',
                                  fontSize: 'var(--text-sm)',
                                  outline: 'none',
                                }}
                                value={selectedCourseId}
                                onChange={(e) => {
                                  setSelectedCourseId(e.target.value);
                                  setInternalFeedback(null);
                                }}
                              >
                                {catalogCourses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.title} ({c.mcqCount} MCQs)
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </>
                    )}

                    {/* Difficulty, Type, and Search Filters */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginRight: '2px' }}>Difficulty:</span>
                          {(['ALL', 'EASY', 'MEDIUM', 'HARD'] as const).map((diff) => {
                            const active = internalDifficulty === diff;
                            return (
                              <button
                                key={diff}
                                type="button"
                                onClick={() => setInternalDifficulty(diff)}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  border: active ? '1px solid var(--neon-cyan)' : '1px solid var(--glass-border)',
                                  background: active ? 'rgba(34, 211, 238, 0.16)' : 'var(--bg-card)',
                                  color: active ? 'var(--neon-cyan)' : 'var(--text-muted)',
                                }}
                              >
                                {diff === 'ALL' ? 'All' : diff}
                              </button>
                            );
                          })}
                        </div>

                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginRight: '2px' }}>Type:</span>
                          {(['ALL', 'CODING', 'MCQ'] as const).map((kind) => {
                            const active = internalItemType === kind;
                            return (
                              <button
                                key={kind}
                                type="button"
                                onClick={() => setInternalItemType(kind)}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '999px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  border: active ? '1px solid var(--primary)' : '1px solid var(--border)',
                                  background: active ? 'var(--subtle-green)' : 'var(--card)',
                                  color: active ? 'var(--primary)' : 'var(--muted-foreground)',
                                }}
                              >
                                {kind === 'ALL' ? 'All' : kind}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                        <Search size={14} style={{ position: 'absolute', left: '10px', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                        <input
                          type="text"
                          value={internalSearch}
                          onChange={(e) => setInternalSearch(e.target.value)}
                          placeholder="Search questions by title, chapter, topic..."
                          style={{
                            width: '100%',
                            padding: '8px 12px 8px 32px',
                            borderRadius: 'var(--radius-sm)',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-main)',
                            fontSize: 'var(--text-xs)',
                            outline: 'none',
                          }}
                        />
                      </div>
                    </div>

                    {/* Random N Difficulty/Type Auto-Pick Bar */}
                    <div
                      style={{
                        display: 'flex',
                        gap: '8px',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--subtle-green)',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--primary)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Shuffle size={13} /> Random N:
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={randomCount}
                          onChange={(e) => setRandomCount(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
                          aria-label="Random question count"
                          style={{
                            width: '54px',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-main)',
                            fontSize: '12px',
                            fontWeight: 700,
                            textAlign: 'center',
                          }}
                        />
                        {[3, 5, 10].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setRandomCount(preset)}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: randomCount === preset ? '1px solid var(--primary)' : '1px solid var(--border)',
                              background: randomCount === preset ? 'var(--subtle-green)' : 'var(--card)',
                              color: randomCount === preset ? 'var(--primary)' : 'var(--foreground)',
                            }}
                          >
                            {preset}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={internalPointsOverride}
                          onChange={(e) => setInternalPointsOverride(e.target.value)}
                          placeholder="Auto pts"
                          title="Optional points per added question (default 50 MCQ / 100 Coding)"
                          style={{
                            width: '74px',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-main)',
                            fontSize: '11px',
                          }}
                        />
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        onClick={() => submitInternalSelection('random')}
                        isLoading={pickingInternal}
                        disabled={loadingInternal || internalTotalCount === 0}
                      >
                        <Shuffle size={13} />
                        Add Random {randomCount}
                        {internalDifficulty !== 'ALL' ? ` ${internalDifficulty}` : ''}
                        {internalItemType !== 'ALL' ? ` ${internalItemType}` : ''}
                      </Button>
                    </div>

                    {internalFeedback && (
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12px',
                          fontWeight: 600,
                          background:
                            internalFeedback.type === 'success'
                              ? 'rgba(34, 197, 94, 0.12)'
                              : 'rgba(239, 68, 68, 0.12)',
                          border:
                            internalFeedback.type === 'success'
                              ? '1px solid rgba(34, 197, 94, 0.35)'
                              : '1px solid rgba(239, 68, 68, 0.35)',
                          color: internalFeedback.type === 'success' ? '#4ade80' : '#fca5a5',
                        }}
                      >
                        {internalFeedback.message}
                      </div>
                    )}

                    {/* Manual Multi-Select Toolbar & Question Checklist */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        Showing <strong style={{ color: 'var(--text-main)' }}>{internalItems.length}</strong> of{' '}
                        <strong style={{ color: 'var(--text-main)' }}>{internalTotalCount}</strong> matching questions
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          onClick={handleSelectAllVisibleInternal}
                          disabled={internalItems.length === 0}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '6px',
                            fontSize: '11px',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            color: 'var(--text-main)',
                            cursor: 'pointer',
                          }}
                        >
                          Select Visible
                        </button>
                        {selectedInternalKeys.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedInternalKeys([])}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '6px',
                              fontSize: '11px',
                              background: 'transparent',
                              border: '1px solid var(--glass-border)',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                            }}
                          >
                            Clear ({selectedInternalKeys.length})
                          </button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => submitInternalSelection('select')}
                          isLoading={pickingInternal}
                          disabled={selectedInternalKeys.length === 0}
                          style={{
                            border: '1px solid rgba(34, 211, 238, 0.45)',
                            color: 'var(--neon-cyan)',
                          }}
                        >
                          <Plus size={13} /> Add Selected ({selectedInternalKeys.length})
                        </Button>
                      </div>
                    </div>

                    {loadingInternal ? (
                      <div style={{ padding: '20px', textAlign: 'center', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                        <Loader2 size={16} className="animate-spin" style={{ display: 'inline-block', marginRight: '6px' }} />
                        Loading questions...
                      </div>
                    ) : internalItems.length === 0 ? (
                      <div
                        style={{
                          padding: '16px',
                          textAlign: 'center',
                          fontSize: 'var(--text-xs)',
                          color: 'var(--text-muted)',
                          background: 'var(--bg-card)',
                          borderRadius: 'var(--radius-sm)',
                        }}
                      >
                        No questions match this source and filter combination.
                      </div>
                    ) : (
                      <div
                        style={{
                          maxHeight: '260px',
                          overflowY: 'auto',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                          paddingRight: '4px',
                        }}
                      >
                        {internalItems.map((item) => {
                          const added = isInternalItemAdded(item);
                          const checked = selectedInternalKeys.includes(item.key);
                          const diffColor =
                            item.difficulty === 'HARD'
                              ? '#f87171'
                              : item.difficulty === 'MEDIUM'
                              ? '#fbbf24'
                              : '#4ade80';

                          return (
                            <label
                              key={item.key}
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '8px 10px',
                                borderRadius: 'var(--radius-sm)',
                                background: checked
                                  ? 'rgba(34, 211, 238, 0.08)'
                                  : 'var(--bg-card)',
                                border: checked
                                  ? '1px solid rgba(34, 211, 238, 0.45)'
                                  : '1px solid var(--glass-border)',
                                cursor: added ? 'default' : 'pointer',
                                opacity: added ? 0.6 : 1,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', flex: 1, minWidth: 0 }}>
                                <input
                                  type="checkbox"
                                  checked={added || checked}
                                  disabled={added}
                                  onChange={() => !added && toggleInternalKey(item.key)}
                                  style={{ marginTop: '3px', flexShrink: 0 }}
                                />
                                <div style={{ minWidth: 0 }}>
                                  <div
                                    style={{
                                      fontSize: '12px',
                                      fontWeight: 600,
                                      color: 'var(--text-main)',
                                      lineHeight: 1.35,
                                      wordBreak: 'break-word',
                                    }}
                                  >
                                    {item.title}
                                  </div>
                                  {item.subtitle && (
                                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                      {item.subtitle}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: '999px',
                                    background:
                                      item.itemType === 'MCQ'
                                        ? 'var(--secondary)'
                                        : 'var(--subtle-green)',
                                    color: item.itemType === 'MCQ' ? 'var(--foreground)' : 'var(--primary)',
                                    border: '1px solid var(--border)',
                                  }}
                                >
                                  {item.itemType === 'MCQ'
                                    ? item.selectionMode === 'multiple'
                                      ? 'MCQ Multi'
                                      : 'MCQ'
                                    : 'CODING'}
                                </span>
                                <span
                                  style={{
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    padding: '2px 6px',
                                    borderRadius: '999px',
                                    border: `1px solid ${diffColor}44`,
                                    color: diffColor,
                                  }}
                                >
                                  {item.difficulty}
                                </span>
                                {added && (
                                  <span style={{ fontSize: '10px', fontWeight: 700, color: '#4ade80' }}>
                                    Added ✓
                                  </span>
                                )}
                              </div>
                            </label>
                          );
                        })}

                        {internalHasMore && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={handleLoadMoreInternal}
                            isLoading={loadingMoreInternal}
                          >
                            Load more ({internalTotalCount - internalItems.length} remaining)
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Preview Card */}
                {previewProblem && (
                  <div
                    style={{
                      background: 'rgba(34,197,94,0.08)',
                      border: '1px solid rgba(34,197,94,0.3)',
                      borderRadius: 'var(--radius-md)',
                      padding: 'var(--space-md)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#4ade80', fontSize: 'var(--text-xs)', fontWeight: 700 }}>
                        <CheckCircle2 size={14} /> Problem Ready
                      </span>
                      <span style={{ fontSize: '11px', background: 'var(--bg-card)', padding: '2px 8px', borderRadius: '10px', color: 'var(--text-muted)' }}>
                        {previewProblem.platform}
                      </span>
                    </div>

                    <h3 style={{ fontSize: 'var(--text-md)', fontWeight: 700, margin: 0 }}>{previewProblem.title}</h3>

                    <div style={{ display: 'flex', gap: '12px', fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>
                      <span>
                        Difficulty: <strong style={{ color: 'var(--neon-cyan)' }}>{previewProblem.difficulty}</strong>
                      </span>
                      <span>Statement ✓</span>
                      <span>Constraints ✓</span>
                    </div>

                    <div style={{ marginTop: '4px' }}>
                      <Button size="sm" onClick={handleAddPreviewToBattle}>
                        <Plus size={14} /> Add to Battle
                      </Button>
                    </div>
                  </div>
                )}

                {/* Added Problems List */}
                <div style={{ marginTop: 'var(--space-sm)' }}>
                  <h4 style={{ fontSize: 'var(--text-sm)', fontWeight: 700, marginBottom: 'var(--space-xs)' }}>
                    Battle Problems ({addedProblems.length})
                  </h4>

                  {addedProblems.length === 0 ? (
                    <p className="text-secondary" style={{ fontSize: 'var(--text-xs)', fontStyle: 'italic' }}>
                      No problems added yet. Choose a source above to add problems.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {addedProblems.map((p, idx) => (
                        <div
                          key={p.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '8px',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--glass-border)',
                            padding: '8px 12px',
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: '1 1 180px', minWidth: 0 }}>
                            <span style={{ fontWeight: 700, fontSize: 'var(--text-xs)', color: 'var(--text-muted)' }}>{idx + 1}.</span>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</div>
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                                {p.platform} • {p.difficulty}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <input
                              type="number"
                              style={{
                                width: '60px',
                                padding: '4px 6px',
                                fontSize: '12px',
                                background: 'var(--bg-elevated)',
                                border: '1px solid var(--glass-border)',
                                color: 'var(--text-main)',
                                borderRadius: '4px',
                              }}
                              value={p.points}
                              onChange={(e) => handlePointsChange(idx, Number(e.target.value))}
                            />
                            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>pts</span>

                            <button
                              type="button"
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                              onClick={() => handleMoveProblem(idx, -1)}
                            >
                              <ArrowUp size={14} />
                            </button>
                            <button
                              type="button"
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                              onClick={() => handleMoveProblem(idx, 1)}
                            >
                              <ArrowDown size={14} />
                            </button>
                            <button
                              type="button"
                              style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}
                              onClick={() => handleRemoveProblem(idx)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Action Footer */}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'var(--space-md)' }}>
                  <Button variant="secondary" onClick={() => setStep(1)}>
                    ← Back
                  </Button>
                  <Button onClick={handleSaveBattle} isLoading={creating} disabled={addedProblems.length === 0}>
                    {creating ? 'Saving Battle...' : isEditing ? 'Update Battle 💾' : 'Create Battle 🚀'}
                  </Button>
                </div>
              </div>
            )}

            {/* STEP 3: Success & Battle Code */}
            {step === 3 && createdBattle && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 'var(--space-md)' }}>
                <div style={{ width: '60px', height: '60px', borderRadius: '50%', background: 'rgba(34,197,94,0.15)', color: '#4ade80', display: 'grid', placeItems: 'center' }}>
                  <CheckCircle2 size={32} />
                </div>

                <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 700, margin: 0 }}>{createdBattle.title} Saved!</h3>

                <div style={{ background: 'var(--bg-card)', border: '2px dashed var(--neon-cyan)', borderRadius: 'var(--radius-md)', padding: 'var(--space-md)', width: '100%' }}>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Battle Join Code</span>
                  <strong style={{ fontSize: '28px', letterSpacing: '3px', color: 'var(--neon-cyan)', fontFamily: 'monospace' }}>
                    {createdBattle.join_code}
                  </strong>
                </div>

                <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(createdBattle.join_code);
                      alert('Battle code copied to clipboard!');
                    }}
                  >
                    <Copy size={14} /> Copy Code
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      window.location.href = `/code-arena/battles/${createdBattle.id}`;
                    }}
                  >
                    Enter Battle Arena →
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* NESTED CREATE INTERNAL PROBLEM MODAL */}
      {showNestedCreateModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.85)',
            zIndex: 2000100,
            display: 'grid',
            placeItems: 'center',
            padding: '16px',
            backdropFilter: 'blur(6px)',
          }}
        >
          <Card
            variant="glass"
            style={{
              maxWidth: '560px',
              width: '100%',
              maxHeight: 'calc(100dvh - 32px)',
              overflowY: 'auto',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--glass-border)',
              padding: '20px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 700 }} className="text-gradient">
                Create Internal BCE Problem
              </h3>
              <button
                type="button"
                onClick={() => setShowNestedCreateModal(false)}
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <ProblemForm onSuccess={handleNestedProblemCreated} />
          </Card>
        </div>
      )}

      {/* NESTED CREATE MCQ MODAL */}
      {showMcqCreatorModal && (
        <McqCreatorModal
          onClose={() => setShowMcqCreatorModal(false)}
          onCreated={handleMcqCreated}
        />
      )}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(wizardContent, document.body) : null;
}
