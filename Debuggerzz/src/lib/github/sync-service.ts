import {
  assertConnectionOwnership,
  assertRepositoryOwnership,
  isBattleEmbargoActive,
  requireAuthenticatedUser,
} from './authorization';
import type {
  GitHubApiClient,
  GitHubFileCommitSummary,
  GitHubRepoContext,
  GitHubTreeEntryInput,
} from './client';
import {
  GitHubConflictError,
  GitHubError,
  GitHubNotFoundError,
  GitHubPermissionError,
  GitHubRateLimitError,
  GitHubValidationError,
  sanitizeGitHubErrorMessage,
} from './errors';
import type { SyncBatchItemResult, SyncBatchResponsePayload } from './outbox-engine';
import type { GitHubStorageStore } from './store';
import type {
  DbProblemInfo,
  DbSheetRef,
  GitHubBackfillStore,
  GitHubSyncStore,
  SyncMetadataWriteRow,
} from './sync-store';
import {
  SUPPORTED_SOLUTION_EXTENSIONS,
  buildCanonicalSolutionPath,
  buildSheetReadmePath,
  computeContentSha256,
  normalizeSolutionLanguage,
  toCanonicalSlug,
  validateGitSha,
  validateRepoFilePath,
  validateRootPath,
  validateStrictSlug,
  type GitHubSolutionLanguage,
} from './validation';

const LOCAL_PROBLEM_ID_RE = /^local-[a-z0-9]+-[a-z0-9._-]+$/i;

export function isLocalImportedProblemId(problemId: string | null | undefined): boolean {
  if (typeof problemId !== 'string') return false;
  const trimmed = problemId.trim();
  return trimmed.length >= 8 && trimmed.length <= 120 && LOCAL_PROBLEM_ID_RE.test(trimmed);
}

function resolveLocalProblemInfo(params: {
  problemId: string;
  problemSlug?: unknown;
  problemTitle?: unknown;
}): DbProblemInfo {
  const safeId = params.problemId.trim();
  if (!isLocalImportedProblemId(safeId)) {
    throw new GitHubValidationError('Invalid imported local problem identifier.');
  }
  const slug =
    typeof params.problemSlug === 'string' && params.problemSlug.trim()
      ? validateStrictSlug(params.problemSlug.trim(), 'problemSlug')
      : toCanonicalSlug(safeId, { fallback: 'imported-problem', maxLength: 100 });
  const rawTitle =
    typeof params.problemTitle === 'string'
      ? params.problemTitle.replace(/[\u0000-\u001f\u007f\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
      : '';
  return {
    id: safeId,
    slug,
    title: rawTitle || slug,
  };
}

export const MAX_SYNC_BATCH_ITEMS = 25;
export const MAX_SOLUTION_SOURCE_BYTES = 200_000;
export const MAX_SYNC_BATCH_TOTAL_BYTES = 1_500_000;
export const MAX_FETCH_SOLUTION_BYTES = 256_000;
const MAX_BRANCH_CONFLICT_RETRIES = 3;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

const FORBIDDEN_BATCH_KEYS = new Set([
  'repoUrl',
  'repositoryUrl',
  'cloneUrl',
  'htmlUrl',
  'installationId',
  'installation_id',
  'token',
  'githubToken',
  'accessToken',
  'userId',
  'user_id',
  'branch',
  'rootPath',
]);

const FORBIDDEN_ITEM_KEYS = new Set([
  'filePath',
  'path',
  'repoUrl',
  'installationId',
  'battleStatus',
  'battleEndTime',
  'now',
  'userId',
  'user_id',
  'status',
  'sourceHash',
  'codeSha256',
  'sha256',
  'studentId',
  'student_id',
  'isAccepted',
  'verdict',
]);

const MARKER_START = '<!-- debuggerzz:start -->';
const MARKER_END = '<!-- debuggerzz:end -->';

export interface SyncServiceContext {
  client: GitHubApiClient;
  connectionStore: Pick<GitHubStorageStore, 'getConnectionByUserId' | 'getActiveRepositoryByUserId'>;
  syncStore: GitHubSyncStore;
  now?: () => number;
}

interface ValidatedCandidate {
  localId: string;
  problem: DbProblemInfo;
  canonicalLang: GitHubSolutionLanguage;
  sourceCode: string;
  sizeBytes: number;
  sha256: string;
  filePath: string;
  relativePath: string;
  submissionId: string | null;
  verifiedSheets: DbSheetRef[];
}

export interface ManifestProblemEntry {
  slug: string;
  title: string;
  sheets: string[];
  files: Record<string, { path: string; sha256: string; updatedAt: string }>;
}

export interface DebuggerzzManifest {
  schemaVersion: 1;
  generator: 'debuggerzz';
  updatedAt: string;
  problems: Record<string, ManifestProblemEntry>;
}

/**
 * Merges updated solutions into `.debuggerzz/manifest.json` deterministically,
 * preserving unrelated keys and existing problem entries.
 */
export function buildUpdatedManifest(
  existingRaw: string | null,
  candidates: ValidatedCandidate[],
  nowIso: string
): string {
  let manifest: DebuggerzzManifest & Record<string, unknown> = {
    schemaVersion: 1,
    generator: 'debuggerzz',
    updatedAt: nowIso,
    problems: {},
  };

  if (existingRaw) {
    try {
      const parsed = JSON.parse(existingRaw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        manifest = {
          ...parsed,
          schemaVersion: 1,
          generator: 'debuggerzz',
          updatedAt: nowIso,
          problems:
            parsed.problems && typeof parsed.problems === 'object' && !Array.isArray(parsed.problems)
              ? { ...parsed.problems }
              : {},
        };
      }
    } catch {
      // Malformed user-edited manifest -> start clean without throwing
    }
  }

  for (const item of candidates) {
    const existing = manifest.problems[item.problem.id];
    const sheetSet = new Set<string>([
      ...(Array.isArray(existing?.sheets) ? existing.sheets : []),
      ...item.verifiedSheets.map((s) => s.slug),
    ]);
    const files: Record<string, { path: string; sha256: string; updatedAt: string }> = {
      ...(existing?.files && typeof existing.files === 'object' ? existing.files : {}),
    };
    files[item.canonicalLang] = {
      path: item.filePath,
      sha256: item.sha256,
      updatedAt: nowIso,
    };

    const sortedFiles: Record<string, { path: string; sha256: string; updatedAt: string }> = {};
    for (const key of Object.keys(files).sort()) {
      sortedFiles[key] = files[key];
    }

    manifest.problems[item.problem.id] = {
      slug: item.problem.slug,
      title: item.problem.title,
      sheets: Array.from(sheetSet).sort(),
      files: sortedFiles,
    };
  }

  const sortedProblems: Record<string, ManifestProblemEntry> = {};
  for (const key of Object.keys(manifest.problems).sort()) {
    sortedProblems[key] = manifest.problems[key];
  }
  manifest.problems = sortedProblems;

  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Replaces only the managed Debuggerzz section inside a README file,
 * preserving unrelated user-authored markdown outside the markers.
 */
export function mergeManagedMarkdown(
  existingContent: string | null,
  heading: string,
  generatedBody: string
): string {
  const managed = `${MARKER_START}\n${generatedBody.trim()}\n${MARKER_END}`;
  if (!existingContent || !existingContent.trim()) {
    return `${heading}\n\n${managed}\n`;
  }

  const startIdx = existingContent.indexOf(MARKER_START);
  const endIdx = existingContent.indexOf(MARKER_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + MARKER_END.length);
    return `${before}${managed}${after}`;
  }

  const sep = existingContent.endsWith('\n') ? '\n' : '\n\n';
  return `${existingContent}${sep}${managed}\n`;
}

function buildRootReadme(existingRaw: string | null, manifestJson: string): string {
  const manifest = JSON.parse(manifestJson) as DebuggerzzManifest;
  const problemIds = Object.keys(manifest.problems);
  const sheetSet = new Set<string>();
  let totalFiles = 0;

  for (const pid of problemIds) {
    const entry = manifest.problems[pid];
    totalFiles += Object.keys(entry.files).length;
    for (const s of entry.sheets) sheetSet.add(s);
  }

  const sheetsList = Array.from(sheetSet).sort();
  const lines = [
    `Synced coding solutions managed by **Debuggerzz** (problem-canonical storage — no duplicate files across sheets).`,
    '',
    `- **Problems solved**: ${problemIds.length}`,
    `- **Solution files**: ${totalFiles}`,
    `- **Sheets indexed**: ${sheetsList.length}`,
  ];
  if (sheetsList.length > 0) {
    lines.push('', '### Coding Sheets');
    for (const slug of sheetsList) {
      lines.push(`- [${slug}](./sheets/${slug}/README.md)`);
    }
  }

  return mergeManagedMarkdown(existingRaw, '# Debuggerzz Solutions', lines.join('\n'));
}

function buildSheetReadme(
  existingRaw: string | null,
  sheet: DbSheetRef,
  manifestJson: string
): string {
  const manifest = JSON.parse(manifestJson) as DebuggerzzManifest;
  const rows: string[] = [];

  for (const pid of Object.keys(manifest.problems).sort()) {
    const entry = manifest.problems[pid];
    if (!entry.sheets.includes(sheet.slug)) continue;
    const links = Object.keys(entry.files)
      .sort()
      .map((lang) => {
        const ext = SUPPORTED_SOLUTION_EXTENSIONS[lang as GitHubSolutionLanguage] ?? lang;
        return `[${lang}](../../problems/${entry.slug}/solution.${ext})`;
      })
      .join(', ');
    rows.push(`| ${entry.title.replace(/\|/g, '\\|')} | ${links || '—'} |`);
  }

  const body = [
    `Index of canonical solutions belonging to **${sheet.title}**.`,
    '',
    '| Problem | Solutions |',
    '|---|---|',
    ...(rows.length > 0 ? rows : ['| _No synced solutions yet_ | — |']),
  ].join('\n');

  return mergeManagedMarkdown(existingRaw, `# ${sheet.title}`, body);
}

const CONTROL_AND_NEWLINE_RE = /[\u0000-\u001f\u007f\r\n]+/g;

const FORBIDDEN_WIP_KEYS = new Set([
  ...FORBIDDEN_BATCH_KEYS,
  ...FORBIDDEN_ITEM_KEYS,
  'submissionId',
  'submission_id',
]);

/**
 * Formats deterministic single-line commit messages for in-progress GitHub commits.
 * Never labels WIP/progress commits as accepted solutions.
 */
export function formatWipCommitMessage(params: {
  commitType?: unknown;
  problemTitle: string;
  commitNote?: unknown;
}): string {
  const kind = params.commitType === 'progress' ? 'progress' : 'wip';
  const cleanTitle =
    String(params.problemTitle || 'problem')
      .replace(CONTROL_AND_NEWLINE_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'problem';
  const rawNote =
    typeof params.commitNote === 'string'
      ? params.commitNote
          .replace(CONTROL_AND_NEWLINE_RE, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 100)
      : '';
  const suffix = rawNote || (kind === 'progress' ? 'updated implementation' : 'in-progress approach');
  return `${kind}: ${cleanTitle} - ${suffix}`.slice(0, 200);
}

interface AtomicCommitOutcome {
  baseCommitSha: string;
  newCommitSha: string;
  candidateCommitSha: string;
  attemptedRefUpdate: boolean;
  blobShaByPath: Map<string, string>;
}

async function commitCandidatesAtomically(params: {
  client: GitHubApiClient;
  repoCtx: GitHubRepoContext;
  branch: string;
  rootPath: string;
  toCommit: ValidatedCandidate[];
  commitMessage: string;
  nowIso: string;
  state: Pick<AtomicCommitOutcome, 'baseCommitSha' | 'newCommitSha' | 'candidateCommitSha' | 'attemptedRefUpdate'>;
}): Promise<Map<string, string>> {
  const { client, repoCtx, branch, rootPath, toCommit, commitMessage, nowIso, state } = params;

  await client.validateRepositoryWriteAccess(repoCtx);

  const blobShaByPath = new Map<string, string>();
  const cachedSolutionBlobShas = new Map<string, string>();
  const manifestPath = validateRepoFilePath(rootPath ? `${rootPath}/.debuggerzz/manifest.json` : '.debuggerzz/manifest.json');
  const rootReadmePath = validateRepoFilePath(rootPath ? `${rootPath}/README.md` : 'README.md');

  const affectedSheets = new Map<string, DbSheetRef>();
  for (const c of toCommit) {
    for (const s of c.verifiedSheets) {
      affectedSheets.set(s.slug, s);
    }
  }

  // Create solution blobs once with bounded concurrency and reuse SHAs across 422 retries.
  const BLOB_CONCURRENCY = 4;
  for (let i = 0; i < toCommit.length; i += BLOB_CONCURRENCY) {
    const slice = toCommit.slice(i, i + BLOB_CONCURRENCY);
    await Promise.all(
      slice.map(async (item) => {
        const blob = await client.createBlob(repoCtx, item.sourceCode);
        cachedSolutionBlobShas.set(item.filePath, blob.sha);
      })
    );
  }

  for (let attempt = 1; attempt <= MAX_BRANCH_CONFLICT_RETRIES; attempt += 1) {
    let refInfo: { ref: string; sha: string };
    try {
      refInfo = await client.getBranchRef(repoCtx, branch);
    } catch (err) {
      if (err instanceof GitHubConflictError && err.status === 409) {
        const bootstrapped = await client.bootstrapEmptyRepository(
          repoCtx,
          branch,
          '# Debuggerzz Solutions\n'
        );
        refInfo = {
          ref: `refs/heads/${branch}`,
          sha: bootstrapped.commitSha,
        };
      } else {
        throw err;
      }
    }

    state.baseCommitSha = refInfo.sha;
    let baseTreeSha: string;
    try {
      baseTreeSha = await client.getCommitTreeSha(repoCtx, state.baseCommitSha);
    } catch (err) {
      if (err instanceof GitHubConflictError || err instanceof GitHubNotFoundError) {
        await new Promise((r) => setTimeout(r, 400));
        baseTreeSha = await client.getCommitTreeSha(repoCtx, state.baseCommitSha);
      } else {
        throw err;
      }
    }

    const readOptionalFile = async (filePath: string): Promise<string | null> => {
      try {
        const res = await client.getFileAtRef(repoCtx, { path: filePath, ref: state.baseCommitSha });
        return res.notModified ? null : res.content;
      } catch (err) {
        if (err instanceof GitHubNotFoundError) return null;
        throw err;
      }
    };

    const [existingManifest, existingRootReadme] = await Promise.all([
      readOptionalFile(manifestPath),
      readOptionalFile(rootReadmePath),
    ]);

    const nextManifest = buildUpdatedManifest(existingManifest, toCommit, nowIso);
    const nextRootReadme = buildRootReadme(existingRootReadme, nextManifest);

    const treeEntries: GitHubTreeEntryInput[] = [];
    blobShaByPath.clear();

    for (const item of toCommit) {
      const sha = cachedSolutionBlobShas.get(item.filePath)!;
      blobShaByPath.set(item.filePath, sha);
      treeEntries.push({ path: item.filePath, mode: '100644', type: 'blob', sha });
    }

    const [manifestBlob, rootReadmeBlob] = await Promise.all([
      client.createBlob(repoCtx, nextManifest),
      client.createBlob(repoCtx, nextRootReadme),
    ]);
    treeEntries.push({ path: manifestPath, mode: '100644', type: 'blob', sha: manifestBlob.sha });
    treeEntries.push({ path: rootReadmePath, mode: '100644', type: 'blob', sha: rootReadmeBlob.sha });

    const sheetList = Array.from(affectedSheets.values());
    for (let i = 0; i < sheetList.length; i += BLOB_CONCURRENCY) {
      const batch = sheetList.slice(i, i + BLOB_CONCURRENCY);
      const sheetEntries = await Promise.all(
        batch.map(async (sheet) => {
          const sheetReadmePath = buildSheetReadmePath(sheet.slug, rootPath);
          const existingSheetReadme = await readOptionalFile(sheetReadmePath);
          const nextSheetReadme = buildSheetReadme(existingSheetReadme, sheet, nextManifest);
          const sheetBlob = await client.createBlob(repoCtx, nextSheetReadme);
          return { path: sheetReadmePath, mode: '100644' as const, type: 'blob' as const, sha: sheetBlob.sha };
        })
      );
      treeEntries.push(...sheetEntries);
    }

    const newTree = await client.createTree(repoCtx, baseTreeSha, treeEntries);
    const newCommit = await client.createCommit(repoCtx, {
      message: commitMessage,
      treeSha: newTree.sha,
      parents: [state.baseCommitSha],
    });

    state.candidateCommitSha = newCommit.sha;
    state.attemptedRefUpdate = true;
    try {
      const updatedRef = await client.updateBranchRef(repoCtx, branch, newCommit.sha);
      state.newCommitSha = updatedRef.sha;
      state.attemptedRefUpdate = false;
      break;
    } catch (err) {
      if (err instanceof GitHubConflictError && err.status === 422 && attempt < MAX_BRANCH_CONFLICT_RETRIES) {
        state.attemptedRefUpdate = false;
        state.candidateCommitSha = '';
        const backoffMs = 250 + Math.floor(Math.random() * 350);
        await new Promise((r) => setTimeout(r, backoffMs));
        continue;
      }
      if (err instanceof GitHubError && !err.isRetryable && err.status >= 400 && err.status < 500) {
        state.attemptedRefUpdate = false;
        state.candidateCommitSha = '';
        throw err;
      }
      if (err instanceof GitHubError && err.isRetryable) {
        try {
          const verifyRef = await client.getBranchRef(repoCtx, branch);
          if (verifyRef.sha === newCommit.sha) {
            state.newCommitSha = verifyRef.sha;
            state.attemptedRefUpdate = false;
            break;
          }
        } catch {
          // Keep attemptedRefUpdate = true so retry reconciles before re-committing.
        }
      }
      throw err;
    }
  }

  return blobShaByPath;
}

/**
 * POST /api/github/sync-batch
 * Commits all validated, non-embargoed, changed solutions in ONE atomic Git Data API commit.
 * Never stores source code in Supabase; persists sync metadata ONLY after commit confirmation.
 */
export async function executeSyncBatch(
  ctx: SyncServiceContext,
  input: {
    user: { id?: string | null } | null;
    body: unknown;
  }
): Promise<{ status: number; body: SyncBatchResponsePayload & { idempotentReplay?: boolean; batchId?: string } }> {
  const user = requireAuthenticatedUser(input.user);
  const nowMs = (ctx.now ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    throw new GitHubValidationError('Request body must be a JSON object.');
  }
  const reqBody = input.body as Record<string, unknown>;
  for (const key of FORBIDDEN_BATCH_KEYS) {
    if (Object.prototype.hasOwnProperty.call(reqBody, key)) {
      throw new GitHubValidationError(`Unsupported field "${key}" in sync-batch request.`);
    }
  }

  const idempotencyKey = typeof reqBody.idempotencyKey === 'string' ? reqBody.idempotencyKey.trim() : '';
  if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    throw new GitHubValidationError('A valid idempotencyKey (8-128 chars, alphanumeric/._:-) is required.');
  }

  if (!Array.isArray(reqBody.items) || reqBody.items.length === 0) {
    throw new GitHubValidationError('Batch must contain at least 1 solution item.');
  }
  if (reqBody.items.length > MAX_SYNC_BATCH_ITEMS) {
    throw new GitHubValidationError(`Batch size exceeds maximum limit of ${MAX_SYNC_BATCH_ITEMS} items.`);
  }

  // Validate connection and active repository strictly from server-side state.
  const connection = assertConnectionOwnership(user.id, await ctx.connectionStore.getConnectionByUserId(user.id));
  const activeRepo = assertRepositoryOwnership(
    user.id,
    await ctx.connectionStore.getActiveRepositoryByUserId(user.id),
    connection
  );
  if (activeRepo.is_archived) {
    throw new GitHubConflictError('Selected repository is archived and read-only.', {
      code: 'GITHUB_VALIDATION_ERROR',
      status: 409,
    });
  }

  // Compute total batch payload byte limit before claiming idempotency row.
  let totalBatchBytes = 0;
  for (const rawItem of reqBody.items) {
    if (rawItem && typeof rawItem === 'object' && typeof (rawItem as any).sourceCode === 'string') {
      totalBatchBytes += Buffer.byteLength((rawItem as any).sourceCode, 'utf8');
    }
  }
  if (totalBatchBytes > MAX_SYNC_BATCH_TOTAL_BYTES) {
    throw new GitHubError('Batch source payload exceeds maximum allowed size.', {
      code: 'GITHUB_VALIDATION_ERROR',
      status: 413,
    });
  }

  const hasExplicitCommitMessage =
    typeof reqBody.commitMessage === 'string' && Boolean(reqBody.commitMessage.trim());
  const commitMessage = hasExplicitCommitMessage
    ? (reqBody.commitMessage as string).trim().slice(0, 200)
    : `feat(solutions): sync ${reqBody.items.length} Debuggerzz solution(s)`;

  // Atomic idempotency claim prevents duplicate GitHub commits on retry.
  const claim = await ctx.syncStore.claimSyncBatch({
    userId: user.id,
    repositoryId: activeRepo.id,
    idempotencyKey,
    branch: activeRepo.default_branch,
    commitMessage,
    itemCount: reqBody.items.length,
  });

  if (claim.kind === 'existing') {
    const existing = claim.batch;
    if (existing.status === 'in_progress') {
      throw new GitHubConflictError('This sync batch is already in progress. Please wait and retry.', {
        code: 'GITHUB_CONFLICT',
        status: 409,
      });
    }
    if (existing.status === 'succeeded' || existing.status === 'partial' || existing.status === 'noop') {
      return {
        status: 200,
        body: {
          success: existing.status === 'succeeded' || existing.status === 'noop',
          batchStatus: existing.status,
          committed: Boolean(existing.result_commit_sha),
          commitSha: existing.result_commit_sha,
          results: Array.isArray(existing.results_json) ? existing.results_json : [],
          idempotentReplay: true,
          batchId: existing.id,
        },
      };
    }
    // Prior failed/conflict batch with a recorded result_commit_sha landed on GitHub before DB persistence failed.
    if (existing.result_commit_sha) {
      return {
        status: 200,
        body: {
          success: false,
          batchStatus: 'partial',
          committed: true,
          commitSha: existing.result_commit_sha,
          results: Array.isArray(existing.results_json) ? existing.results_json : [],
          idempotentReplay: true,
          batchId: existing.id,
        },
      };
    }
    // Prior attempt timed out or failed ambiguously after calling updateBranchRef:
    // reconcile against the live GitHub branch ref before refusing or rotating.
    if (existing.error_code === 'COMMIT_OUTCOME_UNCERTAIN') {
      const marker = Array.isArray(existing.results_json)
        ? existing.results_json.find(
            (r) => r && r.localId === '__batch__' && typeof r.commitSha === 'string' && /^[0-9a-f]{40}$/.test(r.commitSha)
          )
        : undefined;
      const candidateSha = marker?.commitSha;
      if (candidateSha) {
        try {
          const liveRef = await ctx.client.getBranchRef(
            {
              installationId: connection.installation_id,
              repositoryId: activeRepo.repo_id,
              owner: activeRepo.repo_owner,
              repo: activeRepo.repo_name,
            },
            existing.branch
          );
          if (liveRef.sha === candidateSha) {
            await ctx.syncStore.finalizeSyncBatch({
              batchId: existing.id,
              status: 'partial',
              baseCommitSha: existing.base_commit_sha,
              resultCommitSha: candidateSha,
              results: Array.isArray(existing.results_json) ? existing.results_json : [],
              errorCode: null,
              errorMessage: null,
              completedAtIso: nowIso,
            });
            return {
              status: 200,
              body: {
                success: false,
                batchStatus: 'partial',
                committed: true,
                commitSha: candidateSha,
                results: Array.isArray(existing.results_json) ? existing.results_json : [],
                idempotentReplay: true,
                batchId: existing.id,
              },
            };
          }
        } catch {
          // Live reconciliation unavailable; keep key locked against blind duplicate commits.
        }
      }
      throw new GitHubConflictError(
        'Previous commit outcome on GitHub is uncertain. Refusing duplicate commit until reconciled.',
        { code: 'COMMIT_OUTCOME_UNCERTAIN', status: 409, safeToRetryWithNewKey: false }
      );
    }
    // Prior batch definitely failed BEFORE updating the branch ref (zero commit created).
    throw new GitHubConflictError(
      existing.error_message || 'Previous attempt did not commit to GitHub. Safe to retry with a new idempotencyKey.',
      { code: 'PREVIOUS_BATCH_DID_NOT_COMMIT', status: 409, safeToRetryWithNewKey: true }
    );
  }

  const batchId = claim.batchId;
  let baseCommitSha = '';
  let newCommitSha = '';
  let candidateCommitSha = '';
  let attemptedRefUpdate = false;
  const repoCtx: GitHubRepoContext = {
    installationId: connection.installation_id,
    repositoryId: activeRepo.repo_id,
    owner: activeRepo.repo_owner,
    repo: activeRepo.repo_name,
  };

  try {
    // 1. Pre-parse items and collect DB IDs for batched lookup (zero N+1).
    const parsedProblemIds: string[] = [];
    const parsedSubmissionIds: string[] = [];
    for (const rawItem of reqBody.items) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      const r = rawItem as Record<string, unknown>;
      if (typeof r.problemId === 'string' && r.problemId.trim()) parsedProblemIds.push(r.problemId.trim());
      if (typeof r.submissionId === 'string' && r.submissionId.trim()) parsedSubmissionIds.push(r.submissionId.trim());
    }

    const [problemMap, sheetLinkMap, embargoState] = await Promise.all([
      ctx.syncStore.getProblemsByIds(parsedProblemIds),
      ctx.syncStore.getSheetLinksForProblems(parsedProblemIds),
      ctx.syncStore.getBattleEmbargoState({
        userId: user.id,
        problemIds: parsedProblemIds,
        submissionIds: parsedSubmissionIds,
      }),
    ]);

    const itemResults: SyncBatchItemResult[] = [];
    const validCandidates: ValidatedCandidate[] = [];
    const candidateByPath = new Map<string, ValidatedCandidate>();
    const supersededLocalIds = new Map<string, string>(); // supersededLocalId -> winning filePath

    const rootPath = validateRootPath(activeRepo.root_path);

    for (let i = 0; i < reqBody.items.length; i += 1) {
      const rawItem = reqBody.items[i];
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        itemResults.push({
          localId: `item-${i}`,
          problemId: '',
          language: '',
          status: 'failed',
          errorCode: 'GITHUB_VALIDATION_ERROR',
          errorMessage: 'Item must be a JSON object.',
          retryable: false,
        });
        continue;
      }

      const item = rawItem as Record<string, unknown>;
      const localId = typeof item.localId === 'string' && item.localId.trim() ? item.localId.trim().slice(0, 128) : `item-${i}`;
      const problemId = typeof item.problemId === 'string' ? item.problemId.trim() : '';
      const rawLang = typeof item.language === 'string' ? item.language.trim() : '';

      const forbiddenKey = Object.keys(item).find((k) => FORBIDDEN_ITEM_KEYS.has(k));
      if (forbiddenKey) {
        itemResults.push({
          localId,
          problemId,
          language: rawLang,
          status: 'failed',
          errorCode: 'GITHUB_VALIDATION_ERROR',
          errorMessage: `Unsupported item field "${forbiddenKey}".`,
          retryable: false,
        });
        continue;
      }

      // Problem identity check against trusted DB record
      const dbProblem = problemMap.get(problemId);
      if (!dbProblem) {
        itemResults.push({
          localId,
          problemId,
          language: rawLang,
          status: 'failed',
          errorCode: 'INVALID_PROBLEM',
          errorMessage: 'Problem does not exist in Debuggerzz catalog.',
          retryable: false,
        });
        continue;
      }

      // Reject client slug mismatch or traversal attempt
      if (typeof item.problemSlug === 'string' && item.problemSlug.trim()) {
        try {
          const clientSlug = validateStrictSlug(item.problemSlug.trim(), 'problemSlug');
          if (clientSlug !== dbProblem.slug) {
            itemResults.push({
              localId,
              problemId,
              language: rawLang,
              status: 'failed',
              errorCode: 'INVALID_PROBLEM',
              errorMessage: 'Provided problemSlug does not match canonical database slug.',
              retryable: false,
            });
            continue;
          }
        } catch (err) {
          itemResults.push({
            localId,
            problemId,
            language: rawLang,
            status: 'failed',
            errorCode: 'PATH_TRAVERSAL',
            errorMessage: sanitizeGitHubErrorMessage(err instanceof Error ? err.message : 'Invalid slug.'),
            retryable: false,
          });
          continue;
        }
      }

      // Language validation & alias normalization
      let canonicalLang: GitHubSolutionLanguage;
      try {
        canonicalLang = normalizeSolutionLanguage(rawLang);
      } catch (err) {
        itemResults.push({
          localId,
          problemId,
          language: rawLang,
          status: 'failed',
          errorCode: 'INVALID_LANGUAGE',
          errorMessage: sanitizeGitHubErrorMessage(err instanceof Error ? err.message : 'Unsupported language.'),
          retryable: false,
        });
        continue;
      }

      // Source code validation
      const sourceCode = typeof item.sourceCode === 'string' ? item.sourceCode : '';
      const sizeBytes = Buffer.byteLength(sourceCode, 'utf8');
      if (sizeBytes === 0 || sourceCode.includes('\0')) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'GITHUB_VALIDATION_ERROR',
          errorMessage: 'Source code must be non-empty valid UTF-8 text without null bytes.',
          retryable: false,
        });
        continue;
      }
      if (sizeBytes > MAX_SOLUTION_SOURCE_BYTES) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'OVERSIZED_SOURCE',
          errorMessage: `Source code exceeds ${MAX_SOLUTION_SOURCE_BYTES} bytes limit.`,
          retryable: false,
        });
        continue;
      }

      // REQUIRED submissionId ownership, server-authoritative ACCEPTED verdict, integrity & direct battle embargo check
      const submissionId =
        typeof item.submissionId === 'string' && item.submissionId.trim() ? item.submissionId.trim() : null;
      const sourceSha256 = computeContentSha256(sourceCode);
      if (!submissionId) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'SUBMISSION_REQUIRED',
          errorMessage: 'A server-confirmed accepted submissionId is required to sync to GitHub.',
          retryable: false,
        });
        continue;
      }

      const subInfo = embargoState.submissionOwners.get(submissionId);
      if (!subInfo || subInfo.studentId !== user.id) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'FORBIDDEN_SUBMISSION',
          errorMessage: 'Submission does not exist or belongs to another user.',
          retryable: false,
        });
        continue;
      }
      if (!subInfo.status || subInfo.status !== 'ACCEPTED') {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'SUBMISSION_NOT_ACCEPTED',
          errorMessage: 'Only server-confirmed ACCEPTED submissions can be synced to GitHub.',
          retryable: false,
        });
        continue;
      }
      if (!subInfo.problemId || subInfo.problemId !== problemId) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'SUBMISSION_MISMATCH',
          errorMessage: 'Submission does not match the specified problem.',
          retryable: false,
        });
        continue;
      }
      let subCanonicalLang: string | null = null;
      if (typeof subInfo.language === 'string') {
        try {
          subCanonicalLang = normalizeSolutionLanguage(subInfo.language);
        } catch {
          subCanonicalLang = null;
        }
      }
      if (!subCanonicalLang || subCanonicalLang !== canonicalLang) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'SUBMISSION_MISMATCH',
          errorMessage: 'Submission language does not match the requested solution language.',
          retryable: false,
        });
        continue;
      }
      if (!subInfo.sourceCodeSha256 || subInfo.sourceCodeSha256 !== sourceSha256) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'failed',
          errorCode: 'SUBMISSION_MISMATCH',
          errorMessage: 'Source code does not match the accepted submission stored on the server.',
          retryable: false,
        });
        continue;
      }
      if (isBattleEmbargoActive(subInfo.battle, nowMs)) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'embargoed',
          errorCode: 'BATTLE_EMBARGO_ACTIVE',
          errorMessage: 'Battle solution cannot be pushed until the battle ends. Kept safely in queue.',
          retryable: true,
        });
        continue;
      }

      // Indirect problem-level embargo check (cannot be bypassed by omitting battleId or submissionId!)
      const activeBattles = embargoState.problemActiveBattles.get(problemId) ?? [];
      if (activeBattles.some((b) => isBattleEmbargoActive(b, nowMs))) {
        itemResults.push({
          localId,
          problemId,
          language: canonicalLang,
          status: 'embargoed',
          errorCode: 'BATTLE_EMBARGO_ACTIVE',
          errorMessage: 'This problem is part of a scheduled or live battle you joined. Retry after the battle ends.',
          retryable: true,
        });
        continue;
      }

      // Server-generated canonical path
      const filePath = buildCanonicalSolutionPath({
        problemSlug: dbProblem.slug,
        language: canonicalLang,
        rootPath,
      });
      const relativePath = `problems/${dbProblem.slug}/solution.${SUPPORTED_SOLUTION_EXTENSIONS[canonicalLang]}`;
      const verifiedSheets = sheetLinkMap.get(problemId) ?? [];

      const candidate: ValidatedCandidate = {
        localId,
        problem: dbProblem,
        canonicalLang,
        sourceCode,
        sizeBytes,
        sha256: sourceSha256,
        filePath,
        relativePath,
        submissionId,
        verifiedSheets,
      };

      const prev = candidateByPath.get(filePath);
      if (prev) {
        supersededLocalIds.set(prev.localId, filePath);
      }
      candidateByPath.set(filePath, candidate);
    }

    for (const candidate of candidateByPath.values()) {
      validCandidates.push(candidate);
    }

    // 2. Filter unchanged files against persisted sync metadata (avoid empty commits!).
    const existingSyncMap = await ctx.syncStore.getExistingSyncRows({
      userId: user.id,
      repositoryId: activeRepo.id,
      filePaths: validCandidates.map((c) => c.filePath),
    });

    const toCommit: ValidatedCandidate[] = [];
    for (const candidate of validCandidates) {
      const existing = existingSyncMap.get(candidate.filePath);
      if (existing && existing.sync_status === 'synced' && existing.code_sha256 === candidate.sha256) {
        itemResults.push({
          localId: candidate.localId,
          problemId: candidate.problem.id,
          language: candidate.canonicalLang,
          status: 'unchanged',
          filePath: candidate.filePath,
          commitSha: existing.commit_sha,
        });
      } else {
        toCommit.push(candidate);
      }
    }

    // If nothing needs committing, finalize as noop (or partial if other items failed/embargoed) with ZERO GitHub commits!
    if (toCommit.length === 0) {
      const hasErrorsOrEmbargo = itemResults.some((r) => r.status === 'failed' || r.status === 'embargoed');
      const finalStatus = hasErrorsOrEmbargo ? 'partial' : 'noop';
      await ctx.syncStore.finalizeSyncBatch({
        batchId,
        status: finalStatus,
        results: itemResults,
        completedAtIso: nowIso,
      });

      return {
        status: 200,
        body: {
          success: !hasErrorsOrEmbargo,
          batchStatus: finalStatus,
          committed: false,
          commitSha: null,
          results: itemResults,
          batchId,
        },
      };
    }

    // 3-4. Enforce minimum write permissions and commit atomically with bounded 422 retry.
    const commitState = {
      baseCommitSha,
      newCommitSha,
      candidateCommitSha,
      attemptedRefUpdate,
    };
    const resolvedCommitMessage =
      !hasExplicitCommitMessage && toCommit.length === 1
        ? `solution: ${toCommit[0].problem.title.replace(CONTROL_AND_NEWLINE_RE, ' ').trim().slice(0, 80)} - accepted`
        : commitMessage;
    let blobShaByPath: Map<string, string>;
    try {
      blobShaByPath = await commitCandidatesAtomically({
        client: ctx.client,
        repoCtx,
        branch: activeRepo.default_branch,
        rootPath,
        toCommit,
        commitMessage: resolvedCommitMessage,
        nowIso,
        state: commitState,
      });
    } finally {
      baseCommitSha = commitState.baseCommitSha;
      newCommitSha = commitState.newCommitSha;
      candidateCommitSha = commitState.candidateCommitSha;
      attemptedRefUpdate = commitState.attemptedRefUpdate;
    }

    // 5. Persist metadata ONLY after GitHub confirmed the commit ref update.
    const metadataRows: SyncMetadataWriteRow[] = toCommit.map((item) => ({
      user_id: user.id,
      repository_id: activeRepo.id,
      problem_id: item.problem.id,
      submission_id: item.submissionId,
      source_kind: 'submission',
      language: item.canonicalLang,
      file_path: item.filePath,
      blob_sha: blobShaByPath.get(item.filePath)!,
      commit_sha: newCommitSha,
      code_sha256: item.sha256,
      size_bytes: item.sizeBytes,
      sync_status: 'synced',
      idempotency_key: null,
      synced_at: nowIso,
    }));

    await ctx.syncStore.upsertSyncedSolutions(metadataRows);
    await ctx.syncStore.updateRepositoryLastCommit({
      repositoryId: activeRepo.id,
      commitSha: newCommitSha,
      syncedAtIso: nowIso,
    });

    // After GitHub commit & sync metadata are persisted, prune verbose runtime/compiler outputs
    // for those verified ACCEPTED submissions (non-fatal; rows, XP, and source_code stay intact).
    const syncedSubmissionIds = metadataRows
      .map((r) => r.submission_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (syncedSubmissionIds.length > 0 && ctx.syncStore.clearSyncedSubmissionOutputs) {
      try {
        await ctx.syncStore.clearSyncedSubmissionOutputs({
          userId: user.id,
          submissionIds: syncedSubmissionIds,
        });
      } catch (cleanupErr) {
        console.warn('[GITHUB SYNC] Post-commit output cleanup skipped:', cleanupErr);
      }
    }

    for (const item of toCommit) {
      itemResults.push({
        localId: item.localId,
        problemId: item.problem.id,
        language: item.canonicalLang,
        status: 'synced',
        filePath: item.filePath,
        commitSha: newCommitSha,
      });
    }
    for (const [supId, path] of supersededLocalIds.entries()) {
      const winner = toCommit.find((c) => c.filePath === path);
      if (winner) {
        itemResults.push({
          localId: supId,
          problemId: winner.problem.id,
          language: winner.canonicalLang,
          status: 'synced',
          filePath: path,
          commitSha: newCommitSha,
        });
        continue;
      }
      const existing = existingSyncMap.get(path);
      if (existing) {
        const match = candidateByPath.get(path);
        itemResults.push({
          localId: supId,
          problemId: match?.problem.id ?? '',
          language: match?.canonicalLang ?? '',
          status: 'unchanged',
          filePath: path,
          commitSha: existing.commit_sha,
        });
      }
    }

    const hasFailures = itemResults.some((r) => r.status === 'failed' || r.status === 'embargoed');
    const finalStatus = hasFailures ? 'partial' : 'succeeded';

    await ctx.syncStore.finalizeSyncBatch({
      batchId,
      status: finalStatus,
      baseCommitSha,
      resultCommitSha: newCommitSha,
      results: itemResults,
      completedAtIso: nowIso,
    });

    return {
      status: 200,
      body: {
        success: !hasFailures,
        batchStatus: finalStatus,
        committed: true,
        commitSha: newCommitSha,
        results: itemResults,
        batchId,
      },
    };
  } catch (err) {
    const isConflict = err instanceof GitHubConflictError && err.status === 422;
    const commitUncertain = attemptedRefUpdate && !newCommitSha && Boolean(candidateCommitSha);
    const definiteNoCommit = !attemptedRefUpdate && !newCommitSha;
    const errorCode = commitUncertain
      ? 'COMMIT_OUTCOME_UNCERTAIN'
      : err instanceof GitHubError
      ? err.code
      : 'GITHUB_API_ERROR';
    const errorMessage = sanitizeGitHubErrorMessage(err instanceof Error ? err.message : 'GitHub sync failed.');
    await ctx.syncStore.finalizeSyncBatch({
      batchId,
      status: isConflict ? 'conflict' : 'failed',
      baseCommitSha: baseCommitSha || null,
      resultCommitSha: newCommitSha || null,
      results: commitUncertain
        ? [
            {
              localId: '__batch__',
              problemId: '',
              language: '',
              status: 'conflict',
              errorCode: 'COMMIT_OUTCOME_UNCERTAIN',
              commitSha: candidateCommitSha,
            },
          ]
        : [],
      errorCode,
      errorMessage,
      completedAtIso: nowIso,
    });
    if (commitUncertain) {
      throw new GitHubError(
        'GitHub commit outcome is uncertain. Preserving idempotency key for safe reconciliation.',
        {
          code: 'COMMIT_OUTCOME_UNCERTAIN',
          status: 503,
          isRetryable: true,
          safeToRetryWithNewKey: false,
          cause: err,
        }
      );
    }
    if (definiteNoCommit && err instanceof GitHubError) {
      if (err instanceof GitHubRateLimitError) {
        throw new GitHubRateLimitError(err.message, {
          status: err.status,
          retryAfterSeconds: err.retryAfterSeconds,
          resetAt: err.resetAt,
          safeToRetryWithNewKey: true,
        });
      }
      if (err instanceof GitHubConflictError) {
        throw new GitHubConflictError(err.message, {
          code: err.code,
          status: err.status,
          safeToRetryWithNewKey: true,
        });
      }
      if (err.isRetryable) {
        throw new GitHubError(err.message, {
          code: err.code,
          status: err.status,
          isRetryable: true,
          retryAfterSeconds: err.retryAfterSeconds,
          safeToRetryWithNewKey: true,
          cause: err,
        });
      }
    }
    throw err;
  }
}

export interface BackfillResultBody {
  success: true;
  totalAcceptedUnique: number;
  alreadySynced: number;
  embargoed: number;
  remaining: number;
  batchCommitted: boolean;
  commitSha: string | null;
  syncedInBatch: number;
  failedInBatch: number;
  batchStatus: 'succeeded' | 'partial' | 'noop' | 'skipped';
}

/**
 * Backfills historical server-confirmed ACCEPTED submissions for the authenticated user
 * into their connected repository in atomic batches (reusing executeSyncBatch security checks).
 */
export async function executeBackfillSolvedSolutions(
  ctx: SyncServiceContext & { backfillStore: GitHubBackfillStore },
  input: {
    user: { id?: string | null } | null;
    dryRun?: boolean;
    batchSize?: number;
  }
): Promise<{ status: 200; body: BackfillResultBody }> {
  const user = requireAuthenticatedUser(input.user);
  const nowMs = ctx.now?.() ?? Date.now();
  const connection = assertConnectionOwnership(
    user.id,
    await ctx.connectionStore.getConnectionByUserId(user.id)
  );
  const activeRepo = assertRepositoryOwnership(
    user.id,
    await ctx.connectionStore.getActiveRepositoryByUserId(user.id),
    connection
  );

  if (activeRepo.is_archived) {
    throw new GitHubConflictError('Selected repository is archived and read-only.', {
      code: 'GITHUB_VALIDATION_ERROR',
      status: 409,
    });
  }

  const [rawSubs, syncedRows] = await Promise.all([
    ctx.backfillStore.listAcceptedSubmissions(user.id),
    ctx.backfillStore.listSyncedRowsForRepository({ userId: user.id, repositoryId: activeRepo.id }),
  ]);

  // Deduplicate to latest ACCEPTED code submission per (problem_id, canonical language).
  const latestByKey = new Map<
    string,
    { submissionId: string; problemId: string; language: GitHubSolutionLanguage; sourceCode: string; sha256: string; sizeBytes: number }
  >();
  for (const row of rawSubs) {
    if (!row?.id || !row.problem_id || typeof row.source_code !== 'string') continue;
    let canonicalLang: GitHubSolutionLanguage;
    try {
      canonicalLang = normalizeSolutionLanguage(row.language);
    } catch {
      continue; // Skip MCQ / unsupported languages cleanly
    }
    const sizeBytes = Buffer.byteLength(row.source_code, 'utf8');
    if (sizeBytes === 0 || sizeBytes > MAX_SOLUTION_SOURCE_BYTES || row.source_code.includes('\0')) continue;
    const key = `${row.problem_id}:${canonicalLang}`;
    if (!latestByKey.has(key)) {
      latestByKey.set(key, {
        submissionId: String(row.id),
        problemId: String(row.problem_id),
        language: canonicalLang,
        sourceCode: row.source_code,
        sha256: computeContentSha256(row.source_code),
        sizeBytes,
      });
    }
  }

  const syncedHashByKey = new Map<string, string>();
  for (const s of syncedRows) {
    if (s.problem_id && s.language && s.code_sha256) {
      syncedHashByKey.set(`${s.problem_id}:${s.language}`, s.code_sha256);
    }
  }

  const allUnique = Array.from(latestByKey.entries());
  const problemIds = Array.from(new Set(allUnique.map(([, v]) => v.problemId)));
  const submissionIds = allUnique.map(([, v]) => v.submissionId);

  const [problemMap, embargoState] = await Promise.all([
    ctx.syncStore.getProblemsByIds(problemIds),
    ctx.syncStore.getBattleEmbargoState({ userId: user.id, problemIds, submissionIds }),
  ]);

  let totalAcceptedUnique = 0;
  let alreadySynced = 0;
  let embargoed = 0;
  const pending: Array<{
    submissionId: string;
    problemId: string;
    problemSlug: string;
    language: GitHubSolutionLanguage;
    sourceCode: string;
    sizeBytes: number;
  }> = [];

  for (const [key, item] of allUnique) {
    const dbProblem = problemMap.get(item.problemId);
    if (!dbProblem) continue;
    totalAcceptedUnique += 1;
    if (syncedHashByKey.get(key) === item.sha256) {
      alreadySynced += 1;
      continue;
    }
    const subInfo = embargoState.submissionOwners.get(item.submissionId);
    const activeBattles = embargoState.problemActiveBattles.get(item.problemId) ?? [];
    if (
      (subInfo && isBattleEmbargoActive(subInfo.battle, nowMs)) ||
      activeBattles.some((b) => isBattleEmbargoActive(b, nowMs))
    ) {
      embargoed += 1;
      continue;
    }
    pending.push({
      submissionId: item.submissionId,
      problemId: item.problemId,
      problemSlug: dbProblem.slug,
      language: item.language,
      sourceCode: item.sourceCode,
      sizeBytes: item.sizeBytes,
    });
  }

  if (input.dryRun || pending.length === 0) {
    return {
      status: 200,
      body: {
        success: true,
        totalAcceptedUnique,
        alreadySynced,
        embargoed,
        remaining: pending.length,
        batchCommitted: false,
        commitSha: null,
        syncedInBatch: 0,
        failedInBatch: 0,
        batchStatus: pending.length === 0 ? 'noop' : 'skipped',
      },
    };
  }

  const maxItems = Math.min(MAX_SYNC_BATCH_ITEMS, Math.max(1, Math.floor(input.batchSize ?? MAX_SYNC_BATCH_ITEMS)));
  const chunk: typeof pending = [];
  let totalBytes = 0;
  for (const p of pending) {
    if (chunk.length >= maxItems) break;
    if (chunk.length > 0 && totalBytes + p.sizeBytes > MAX_SYNC_BATCH_TOTAL_BYTES - 150_000) break;
    chunk.push(p);
    totalBytes += p.sizeBytes;
  }

  const sortedIds = chunk.map((c) => c.submissionId).sort().join(',');
  const baseKey = `backfill-${computeContentSha256(`${activeRepo.id}:${sortedIds}`).slice(0, 32)}`;
  const items = chunk.map((c, idx) => ({
    localId: `bf-${idx}-${c.submissionId.slice(0, 12)}`,
    problemId: c.problemId,
    problemSlug: c.problemSlug,
    language: c.language,
    sourceCode: c.sourceCode,
    submissionId: c.submissionId,
  }));

  let syncRes;
  try {
    syncRes = await executeSyncBatch(ctx, {
      user,
      body: {
        idempotencyKey: baseKey,
        commitMessage: `chore(debuggerzz): backfill ${chunk.length} accepted solution(s)`,
        items,
      },
    });
  } catch (err) {
    if (err instanceof GitHubConflictError && err.safeToRetryWithNewKey) {
      syncRes = await executeSyncBatch(ctx, {
        user,
        body: {
          idempotencyKey: `${baseKey}-${nowMs.toString(36)}`,
          commitMessage: `chore(debuggerzz): backfill ${chunk.length} accepted solution(s)`,
          items,
        },
      });
    } else {
      throw err;
    }
  }

  const syncedInBatch = syncRes.body.results.filter((r) => r.status === 'synced').length;
  const failedInBatch = syncRes.body.results.filter((r) => r.status === 'failed').length;
  const embargoedInBatch = syncRes.body.results.filter((r) => r.status === 'embargoed').length;
  const remaining = Math.max(0, pending.length - syncedInBatch - embargoedInBatch);

  return {
    status: 200,
    body: {
      success: true,
      totalAcceptedUnique,
      alreadySynced: alreadySynced + syncedInBatch,
      embargoed: embargoed + embargoedInBatch,
      remaining,
      batchCommitted: syncRes.body.committed,
      commitSha: syncRes.body.commitSha,
      syncedInBatch,
      failedInBatch,
      batchStatus:
        syncRes.body.batchStatus === 'noop'
          ? 'noop'
          : syncRes.body.batchStatus === 'succeeded'
          ? 'succeeded'
          : 'partial',
    },
  };
}

export interface SyncWipResponsePayload {
  success: boolean;
  status: 'synced' | 'noop';
  committed: boolean;
  commitSha: string | null;
  commitMessage: string;
  filePath: string;
  problemId: string;
  language: GitHubSolutionLanguage;
  idempotentReplay?: boolean;
  batchId?: string;
}

/**
 * POST /api/github/sync-wip
 * Explicitly commits an in-progress / half-solved solution to the student's GitHub repository.
 * NEVER modifies coding_submissions, student_completed_problems, solved status, or XP.
 * Enforces connection/repo ownership, non-archived repos, idempotency, SHA conflict retry,
 * and Live Battle embargoes server-side.
 */
export async function executeSyncWip(
  ctx: SyncServiceContext,
  input: {
    user: { id?: string | null } | null;
    body: unknown;
  }
): Promise<{ status: number; body: SyncWipResponsePayload }> {
  const user = requireAuthenticatedUser(input.user);
  const nowMs = (ctx.now ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();

  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    throw new GitHubValidationError('Request body must be a JSON object.');
  }
  const reqBody = input.body as Record<string, unknown>;
  for (const key of FORBIDDEN_WIP_KEYS) {
    if (Object.prototype.hasOwnProperty.call(reqBody, key)) {
      throw new GitHubValidationError(`Unsupported field "${key}" in sync-wip request.`);
    }
  }

  const idempotencyKey = typeof reqBody.idempotencyKey === 'string' ? reqBody.idempotencyKey.trim() : '';
  if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    throw new GitHubValidationError('A valid idempotencyKey (8-128 chars, alphanumeric/._:-) is required.');
  }

  const problemId = typeof reqBody.problemId === 'string' ? reqBody.problemId.trim() : '';
  if (!problemId) {
    throw new GitHubValidationError('problemId is required.');
  }

  const canonicalLang = normalizeSolutionLanguage(reqBody.language);
  const sourceCode = typeof reqBody.sourceCode === 'string' ? reqBody.sourceCode : '';
  const sizeBytes = Buffer.byteLength(sourceCode, 'utf8');
  if (sizeBytes === 0 || sourceCode.includes('\0')) {
    throw new GitHubValidationError('Source code must be non-empty valid UTF-8 text without null bytes.');
  }
  if (sizeBytes > MAX_SOLUTION_SOURCE_BYTES) {
    throw new GitHubError(`Source code exceeds ${MAX_SOLUTION_SOURCE_BYTES} bytes limit.`, {
      code: 'GITHUB_VALIDATION_ERROR',
      status: 413,
    });
  }

  if (reqBody.commitType !== undefined && reqBody.commitType !== 'wip' && reqBody.commitType !== 'progress') {
    throw new GitHubValidationError('commitType must be "wip" or "progress".');
  }

  const connection = assertConnectionOwnership(user.id, await ctx.connectionStore.getConnectionByUserId(user.id));
  const activeRepo = assertRepositoryOwnership(
    user.id,
    await ctx.connectionStore.getActiveRepositoryByUserId(user.id),
    connection
  );
  if (activeRepo.is_archived) {
    throw new GitHubConflictError('Selected repository is archived and read-only.', {
      code: 'GITHUB_VALIDATION_ERROR',
      status: 409,
    });
  }

  const isLocalImported = isLocalImportedProblemId(problemId);
  let dbProblem: DbProblemInfo;
  let dbProblemIdForMeta: string | null;
  let verifiedSheets: DbSheetRef[] = [];

  if (isLocalImported) {
    dbProblem = resolveLocalProblemInfo({
      problemId,
      problemSlug: reqBody.problemSlug,
      problemTitle: reqBody.problemTitle,
    });
    // Cross-check if this imported problem also exists in catalog so Live Battle embargoes cannot be bypassed.
    const matchedDb = await ctx.syncStore.getProblemBySlug(dbProblem.slug);
    dbProblemIdForMeta = matchedDb?.id ?? null;
    if (matchedDb?.id) {
      const [sheetLinkMap, embargoState] = await Promise.all([
        ctx.syncStore.getSheetLinksForProblems([matchedDb.id]),
        ctx.syncStore.getBattleEmbargoState({ userId: user.id, problemIds: [matchedDb.id], submissionIds: [] }),
      ]);
      verifiedSheets = sheetLinkMap.get(matchedDb.id) ?? [];
      const activeBattles = embargoState.problemActiveBattles.get(matchedDb.id) ?? [];
      if (activeBattles.some((b) => isBattleEmbargoActive(b, nowMs))) {
        throw new GitHubConflictError(
          'This problem is part of a scheduled or live battle you joined. Retry after the battle ends.',
          { code: 'BATTLE_EMBARGO_ACTIVE', status: 409 }
        );
      }
    }
  } else {
    const [problemMap, sheetLinkMap, embargoState] = await Promise.all([
      ctx.syncStore.getProblemsByIds([problemId]),
      ctx.syncStore.getSheetLinksForProblems([problemId]),
      ctx.syncStore.getBattleEmbargoState({ userId: user.id, problemIds: [problemId], submissionIds: [] }),
    ]);

    const found = problemMap.get(problemId);
    if (!found) {
      throw new GitHubNotFoundError('Problem does not exist in Debuggerzz catalog.');
    }
    dbProblem = found;
    dbProblemIdForMeta = found.id;

    if (typeof reqBody.problemSlug === 'string' && reqBody.problemSlug.trim()) {
      const clientSlug = validateStrictSlug(reqBody.problemSlug.trim(), 'problemSlug');
      if (clientSlug !== dbProblem.slug) {
        throw new GitHubValidationError('Provided problemSlug does not match canonical database slug.');
      }
    }

    const activeBattles = embargoState.problemActiveBattles.get(problemId) ?? [];
    if (activeBattles.some((b) => isBattleEmbargoActive(b, nowMs))) {
      throw new GitHubConflictError(
        'This problem is part of a scheduled or live battle you joined. Retry after the battle ends.',
        { code: 'BATTLE_EMBARGO_ACTIVE', status: 409 }
      );
    }
    verifiedSheets = sheetLinkMap.get(problemId) ?? [];
  }

  const rootPath = validateRootPath(activeRepo.root_path);
  const filePath = buildCanonicalSolutionPath({
    problemSlug: dbProblem.slug,
    language: canonicalLang,
    rootPath,
  });
  const relativePath = `problems/${dbProblem.slug}/solution.${SUPPORTED_SOLUTION_EXTENSIONS[canonicalLang]}`;
  const commitMessage = formatWipCommitMessage({
    commitType: reqBody.commitType,
    problemTitle: dbProblem.title,
    commitNote: reqBody.commitNote,
  });
  const sourceSha256 = computeContentSha256(sourceCode);

  const claim = await ctx.syncStore.claimSyncBatch({
    userId: user.id,
    repositoryId: activeRepo.id,
    idempotencyKey,
    branch: activeRepo.default_branch,
    commitMessage,
    itemCount: 1,
  });

  if (claim.kind === 'existing') {
    const existing = claim.batch;
    if (existing.status === 'in_progress') {
      throw new GitHubConflictError('This commit is already in progress. Please wait a moment.', {
        code: 'GITHUB_CONFLICT',
        status: 409,
      });
    }
    if (existing.status === 'succeeded' || existing.status === 'noop') {
      return {
        status: 200,
        body: {
          success: true,
          status: existing.status === 'noop' ? 'noop' : 'synced',
          committed: Boolean(existing.result_commit_sha),
          commitSha: existing.result_commit_sha,
          commitMessage: existing.commit_message,
          filePath,
          problemId: dbProblem.id,
          language: canonicalLang,
          idempotentReplay: true,
          batchId: existing.id,
        },
      };
    }
    if (existing.result_commit_sha) {
      return {
        status: 200,
        body: {
          success: true,
          status: 'synced',
          committed: true,
          commitSha: existing.result_commit_sha,
          commitMessage: existing.commit_message,
          filePath,
          problemId: dbProblem.id,
          language: canonicalLang,
          idempotentReplay: true,
          batchId: existing.id,
        },
      };
    }
    if (existing.error_code === 'COMMIT_OUTCOME_UNCERTAIN') {
      const marker = Array.isArray(existing.results_json)
        ? existing.results_json.find(
            (r) => r && r.localId === '__batch__' && typeof r.commitSha === 'string' && /^[0-9a-f]{40}$/.test(r.commitSha)
          )
        : undefined;
      if (marker?.commitSha) {
        try {
          const liveRef = await ctx.client.getBranchRef(
            {
              installationId: connection.installation_id,
              repositoryId: activeRepo.repo_id,
              owner: activeRepo.repo_owner,
              repo: activeRepo.repo_name,
            },
            existing.branch
          );
          if (liveRef.sha === marker.commitSha) {
            await ctx.syncStore.finalizeSyncBatch({
              batchId: existing.id,
              status: 'succeeded',
              baseCommitSha: existing.base_commit_sha,
              resultCommitSha: marker.commitSha,
              results: [
                {
                  localId: 'wip',
                  problemId: dbProblem.id,
                  language: canonicalLang,
                  status: 'synced',
                  filePath,
                  commitSha: marker.commitSha,
                },
              ],
              errorCode: null,
              errorMessage: null,
              completedAtIso: nowIso,
            });
            return {
              status: 200,
              body: {
                success: true,
                status: 'synced',
                committed: true,
                commitSha: marker.commitSha,
                commitMessage: existing.commit_message,
                filePath,
                problemId: dbProblem.id,
                language: canonicalLang,
                idempotentReplay: true,
                batchId: existing.id,
              },
            };
          }
        } catch {
          // Keep key locked until reconciled.
        }
      }
      throw new GitHubConflictError(
        'Previous commit outcome on GitHub is uncertain. Refusing duplicate commit until reconciled.',
        { code: 'COMMIT_OUTCOME_UNCERTAIN', status: 409, safeToRetryWithNewKey: false }
      );
    }
    throw new GitHubConflictError(
      existing.error_message || 'Previous attempt did not commit to GitHub. Safe to retry with a new idempotencyKey.',
      { code: 'PREVIOUS_BATCH_DID_NOT_COMMIT', status: 409, safeToRetryWithNewKey: true }
    );
  }

  const batchId = claim.batchId;
  const repoCtx: GitHubRepoContext = {
    installationId: connection.installation_id,
    repositoryId: activeRepo.repo_id,
    owner: activeRepo.repo_owner,
    repo: activeRepo.repo_name,
  };
  const commitState = {
    baseCommitSha: '',
    newCommitSha: '',
    candidateCommitSha: '',
    attemptedRefUpdate: false,
  };

  try {
    const existingSyncMap = await ctx.syncStore.getExistingSyncRows({
      userId: user.id,
      repositoryId: activeRepo.id,
      filePaths: [filePath],
    });
    const existingRow = existingSyncMap.get(filePath);
    if (existingRow && existingRow.sync_status === 'synced' && existingRow.code_sha256 === sourceSha256) {
      await ctx.syncStore.finalizeSyncBatch({
        batchId,
        status: 'noop',
        resultCommitSha: existingRow.commit_sha,
        results: [
          {
            localId: 'wip',
            problemId: dbProblem.id,
            language: canonicalLang,
            status: 'unchanged',
            filePath,
            commitSha: existingRow.commit_sha,
          },
        ],
        completedAtIso: nowIso,
      });
      return {
        status: 200,
        body: {
          success: true,
          status: 'noop',
          committed: false,
          commitSha: existingRow.commit_sha,
          commitMessage,
          filePath,
          problemId: dbProblem.id,
          language: canonicalLang,
          batchId,
        },
      };
    }

    const candidate: ValidatedCandidate = {
      localId: 'wip',
      problem: dbProblem,
      canonicalLang,
      sourceCode,
      sizeBytes,
      sha256: sourceSha256,
      filePath,
      relativePath,
      submissionId: null,
      verifiedSheets,
    };

    const blobShaByPath = await commitCandidatesAtomically({
      client: ctx.client,
      repoCtx,
      branch: activeRepo.default_branch,
      rootPath,
      toCommit: [candidate],
      commitMessage,
      nowIso,
      state: commitState,
    });

    await ctx.syncStore.upsertSyncedSolutions([
      {
        user_id: user.id,
        repository_id: activeRepo.id,
        problem_id: dbProblemIdForMeta,
        submission_id: null,
        source_kind: 'snippet',
        language: canonicalLang,
        file_path: filePath,
        blob_sha: blobShaByPath.get(filePath)!,
        commit_sha: commitState.newCommitSha,
        code_sha256: sourceSha256,
        size_bytes: sizeBytes,
        sync_status: 'synced',
        idempotency_key: null,
        synced_at: nowIso,
      },
    ]);
    await ctx.syncStore.updateRepositoryLastCommit({
      repositoryId: activeRepo.id,
      commitSha: commitState.newCommitSha,
      syncedAtIso: nowIso,
    });
    await ctx.syncStore.finalizeSyncBatch({
      batchId,
      status: 'succeeded',
      baseCommitSha: commitState.baseCommitSha,
      resultCommitSha: commitState.newCommitSha,
      results: [
        {
          localId: 'wip',
          problemId: dbProblem.id,
          language: canonicalLang,
          status: 'synced',
          filePath,
          commitSha: commitState.newCommitSha,
        },
      ],
      completedAtIso: nowIso,
    });

    return {
      status: 200,
      body: {
        success: true,
        status: 'synced',
        committed: true,
        commitSha: commitState.newCommitSha,
        commitMessage,
        filePath,
        problemId: dbProblem.id,
        language: canonicalLang,
        batchId,
      },
    };
  } catch (err) {
    const isConflict = err instanceof GitHubConflictError && err.status === 422;
    const commitUncertain =
      commitState.attemptedRefUpdate && !commitState.newCommitSha && Boolean(commitState.candidateCommitSha);
    const definiteNoCommit = !commitState.attemptedRefUpdate && !commitState.newCommitSha;
    const errorCode = commitUncertain
      ? 'COMMIT_OUTCOME_UNCERTAIN'
      : err instanceof GitHubError
      ? err.code
      : 'GITHUB_API_ERROR';
    const errorMessage = sanitizeGitHubErrorMessage(err instanceof Error ? err.message : 'GitHub commit failed.');
    await ctx.syncStore.finalizeSyncBatch({
      batchId,
      status: isConflict ? 'conflict' : 'failed',
      baseCommitSha: commitState.baseCommitSha || null,
      resultCommitSha: commitState.newCommitSha || null,
      results: commitUncertain
        ? [
            {
              localId: '__batch__',
              problemId: dbProblem.id,
              language: canonicalLang,
              status: 'conflict',
              errorCode: 'COMMIT_OUTCOME_UNCERTAIN',
              commitSha: commitState.candidateCommitSha,
            },
          ]
        : [],
      errorCode,
      errorMessage,
      completedAtIso: nowIso,
    });
    if (commitUncertain) {
      throw new GitHubError(
        'GitHub commit outcome is uncertain. Preserving idempotency key for safe reconciliation.',
        {
          code: 'COMMIT_OUTCOME_UNCERTAIN',
          status: 503,
          isRetryable: true,
          safeToRetryWithNewKey: false,
          cause: err,
        }
      );
    }
    if (definiteNoCommit && err instanceof GitHubError) {
      if (err instanceof GitHubRateLimitError) {
        throw new GitHubRateLimitError(err.message, {
          status: err.status,
          retryAfterSeconds: err.retryAfterSeconds,
          resetAt: err.resetAt,
          safeToRetryWithNewKey: true,
        });
      }
      if (err instanceof GitHubConflictError) {
        throw new GitHubConflictError(err.message, {
          code: err.code,
          status: err.status,
          safeToRetryWithNewKey: true,
        });
      }
      if (err.isRetryable) {
        throw new GitHubError(err.message, {
          code: err.code,
          status: err.status,
          isRetryable: true,
          retryAfterSeconds: err.retryAfterSeconds,
          safeToRetryWithNewKey: true,
          cause: err,
        });
      }
    }
    throw err;
  }
}

/**
 * GET /api/github/solution
 * Fetches ONLY the requested canonical solution file from the user's selected repo/branch (or exact commit SHA).
 * Supports ETag / If-None-Match conditional requests and never downloads the entire repo.
 */
export async function executeGetSolution(
  ctx: SyncServiceContext,
  input: {
    user: { id?: string | null } | null;
    problemId?: string | null;
    problemSlug?: string | null;
    language: string | null;
    ref?: string | null;
    ifNoneMatch?: string | null;
  }
): Promise<
  | { status: 304; etag: string | null }
  | {
      status: 200;
      etag: string | null;
      body: {
        success: true;
        data: {
          problemId: string;
          problemSlug: string;
          language: GitHubSolutionLanguage;
          filePath: string;
          branch: string;
          ref: string;
          sha: string;
          sizeBytes: number;
          etag: string | null;
          sourceCode: string;
        };
      };
    }
> {
  const user = requireAuthenticatedUser(input.user);
  const canonicalLang = normalizeSolutionLanguage(input.language);

  const problemId = input.problemId?.trim() || null;
  const problemSlug = input.problemSlug?.trim() || null;
  if (!problemId && !problemSlug) {
    throw new GitHubValidationError('Either problemId or problemSlug is required.');
  }

  const validatedRef = input.ref?.trim() ? validateGitSha(input.ref.trim(), 'commit SHA') : null;

  let dbProblem: DbProblemInfo | null = null;
  if (problemId && isLocalImportedProblemId(problemId)) {
    dbProblem = resolveLocalProblemInfo({ problemId, problemSlug });
  } else if (problemId) {
    const map = await ctx.syncStore.getProblemsByIds([problemId]);
    dbProblem = map.get(problemId) ?? null;
  } else if (problemSlug) {
    const safeSlug = validateStrictSlug(problemSlug, 'problemSlug');
    dbProblem = await ctx.syncStore.getProblemBySlug(safeSlug);
  }
  if (!dbProblem) {
    throw new GitHubNotFoundError('Problem not found in Debuggerzz catalog.');
  }

  const connection = assertConnectionOwnership(user.id, await ctx.connectionStore.getConnectionByUserId(user.id));
  const activeRepo = assertRepositoryOwnership(
    user.id,
    await ctx.connectionStore.getActiveRepositoryByUserId(user.id),
    connection
  );

  const filePath = buildCanonicalSolutionPath({
    problemSlug: dbProblem.slug,
    language: canonicalLang,
    rootPath: activeRepo.root_path,
  });

  const repoCtx: GitHubRepoContext = {
    installationId: connection.installation_id,
    repositoryId: activeRepo.repo_id,
    owner: activeRepo.repo_owner,
    repo: activeRepo.repo_name,
  };

  const targetRef = validatedRef ?? activeRepo.default_branch;

  let fetched;
  try {
    fetched = await ctx.client.getFileAtRef(repoCtx, {
      path: filePath,
      ref: targetRef,
      ifNoneMatch: validatedRef ? null : input.ifNoneMatch,
      maxBytes: MAX_FETCH_SOLUTION_BYTES,
    });
  } catch (err) {
    if (err instanceof GitHubNotFoundError) {
      // Distinguish deleted repository from missing solution file cleanly.
      try {
        await ctx.client.getRepository(repoCtx);
      } catch (repoErr) {
        if (repoErr instanceof GitHubNotFoundError) {
          throw new GitHubNotFoundError('Selected GitHub repository no longer exists or access was removed.');
        }
        throw repoErr;
      }
      throw new GitHubNotFoundError('Solution file not found in the selected GitHub repository.');
    }
    if (err instanceof GitHubPermissionError) {
      throw err;
    }
    throw err;
  }

  if (fetched.notModified) {
    return { status: 304, etag: fetched.etag };
  }

  return {
    status: 200,
    etag: fetched.etag,
    body: {
      success: true,
      data: {
        problemId: dbProblem.id,
        problemSlug: dbProblem.slug,
        language: canonicalLang,
        filePath,
        branch: activeRepo.default_branch,
        ref: targetRef,
        sha: fetched.sha,
        sizeBytes: fetched.size,
        etag: fetched.etag,
        sourceCode: fetched.content,
      },
    },
  };
}

export interface SolutionHistoryResponsePayload {
  success: true;
  data: {
    problemId: string;
    problemSlug: string;
    language: GitHubSolutionLanguage;
    filePath: string;
    branch: string;
    commits: GitHubFileCommitSummary[];
  };
}

/**
 * GET /api/github/solution/history
 * Returns recent GitHub commits for a single problem + language file (never exposes tokens).
 */
export async function executeGetSolutionHistory(
  ctx: SyncServiceContext,
  input: {
    user: { id?: string | null } | null;
    problemId?: string | null;
    problemSlug?: string | null;
    language: string | null;
    perPage?: number;
  }
): Promise<{ status: 200; body: SolutionHistoryResponsePayload }> {
  const user = requireAuthenticatedUser(input.user);
  const canonicalLang = normalizeSolutionLanguage(input.language);

  const problemId = input.problemId?.trim() || null;
  const problemSlug = input.problemSlug?.trim() || null;
  if (!problemId && !problemSlug) {
    throw new GitHubValidationError('Either problemId or problemSlug is required.');
  }

  let dbProblem: DbProblemInfo | null = null;
  if (problemId && isLocalImportedProblemId(problemId)) {
    dbProblem = resolveLocalProblemInfo({ problemId, problemSlug });
  } else if (problemId) {
    const map = await ctx.syncStore.getProblemsByIds([problemId]);
    dbProblem = map.get(problemId) ?? null;
  } else if (problemSlug) {
    const safeSlug = validateStrictSlug(problemSlug, 'problemSlug');
    dbProblem = await ctx.syncStore.getProblemBySlug(safeSlug);
  }
  if (!dbProblem) {
    throw new GitHubNotFoundError('Problem not found in Debuggerzz catalog.');
  }

  const connection = assertConnectionOwnership(user.id, await ctx.connectionStore.getConnectionByUserId(user.id));
  const activeRepo = assertRepositoryOwnership(
    user.id,
    await ctx.connectionStore.getActiveRepositoryByUserId(user.id),
    connection
  );

  const filePath = buildCanonicalSolutionPath({
    problemSlug: dbProblem.slug,
    language: canonicalLang,
    rootPath: activeRepo.root_path,
  });

  const repoCtx: GitHubRepoContext = {
    installationId: connection.installation_id,
    repositoryId: activeRepo.repo_id,
    owner: activeRepo.repo_owner,
    repo: activeRepo.repo_name,
  };

  let commits: GitHubFileCommitSummary[] = [];
  try {
    commits = await ctx.client.listFileCommits(repoCtx, {
      path: filePath,
      ref: activeRepo.default_branch,
      perPage: input.perPage,
    });
  } catch (err) {
    // Empty repo (409) or no commits yet for this file returns [] cleanly.
    if (err instanceof GitHubConflictError && err.status === 409) {
      commits = [];
    } else if (err instanceof GitHubNotFoundError) {
      try {
        await ctx.client.getRepository(repoCtx);
      } catch (repoErr) {
        if (repoErr instanceof GitHubNotFoundError) {
          throw new GitHubNotFoundError('Selected GitHub repository no longer exists or access was removed.');
        }
        throw repoErr;
      }
      commits = [];
    } else {
      throw err;
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      data: {
        problemId: dbProblem.id,
        problemSlug: dbProblem.slug,
        language: canonicalLang,
        filePath,
        branch: activeRepo.default_branch,
        commits,
      },
    },
  };
}
