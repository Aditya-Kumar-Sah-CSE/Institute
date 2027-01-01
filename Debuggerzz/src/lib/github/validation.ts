import crypto from 'node:crypto';
import { GitHubAuthError, GitHubValidationError } from './errors';

export const STRICT_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REPO_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9])?$/;
const SHA_RE = /^[0-9a-f]{40}$/i;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const BRANCH_FORBIDDEN_RE = /[\s~^:?*[\\]|\.\.|\/\/|^\/|\/$|\.lock$|@\{/;

const WINDOWS_RESERVED_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

export const SUPPORTED_SOLUTION_EXTENSIONS = {
  cpp17: 'cpp',
  c: 'c',
  java: 'java',
  python: 'py',
  javascript: 'js',
  html: 'html',
  sql: 'sql',
} as const;

export type GitHubSolutionLanguage = keyof typeof SUPPORTED_SOLUTION_EXTENSIONS;

const EXCLUDED_LANGUAGES = new Set(['mcq_single', 'mcq_multi']);

/**
 * Deterministic, Unicode-safe, path-safe canonical slug generator.
 * Never uses Math.random() and prevents Windows reserved names / trailing hyphens.
 */
export function toCanonicalSlug(
  input: string,
  options: { fallback?: string; maxLength?: number } = {}
): string {
  const maxLength = Math.max(1, Math.min(options.maxLength ?? 100, 120));
  const fallback = options.fallback ?? 'item';

  let slug = String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (slug.length > maxLength) {
    slug = slug.slice(0, maxLength).replace(/-+$/g, '');
  }

  if (!slug) {
    slug = fallback;
  }

  if (WINDOWS_RESERVED_NAMES.has(slug)) {
    slug = `item-${slug}`.slice(0, maxLength).replace(/-+$/g, '');
  }

  return slug;
}

/**
 * Resolves slug collisions deterministically using a truncated SHA-256 of the immutable entity ID.
 */
export function buildDeterministicUniqueSlug(
  baseInput: string,
  entityId: string,
  existingSlugs: ReadonlySet<string>,
  options: { fallback?: string; maxLength?: number } = {}
): string {
  const maxLength = Math.max(12, Math.min(options.maxLength ?? 100, 120));
  const base = toCanonicalSlug(baseInput, { fallback: options.fallback, maxLength });
  if (!existingSlugs.has(base)) return base;

  const hash = crypto.createHash('sha256').update(String(entityId)).digest('hex');
  for (const suffixLen of [8, 12, 16]) {
    const trimmedBase = base.slice(0, maxLength - suffixLen - 1).replace(/-+$/g, '') || 'item';
    const candidate = `${trimmedBase}-${hash.slice(0, suffixLen)}`;
    if (!existingSlugs.has(candidate)) return candidate;
  }
  return `id-${hash.slice(0, Math.min(32, maxLength - 3))}`;
}

export function validateStrictSlug(slug: string, label = 'slug'): string {
  if (typeof slug !== 'string' || slug.length < 1 || slug.length > 120 || !STRICT_SLUG_RE.test(slug)) {
    throw new GitHubValidationError(`Invalid ${label}: must match lowercase ASCII kebab-case (1-120 chars).`);
  }
  if (WINDOWS_RESERVED_NAMES.has(slug)) {
    throw new GitHubValidationError(`Invalid ${label}: reserved filesystem name is not allowed.`);
  }
  return slug;
}

export function validatePositiveInteger(value: unknown, label: string): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new GitHubValidationError(`Invalid ${label}: expected a positive integer.`);
  }
  return num;
}

export function validateRepoOwner(owner: string): string {
  if (typeof owner !== 'string' || !REPO_OWNER_RE.test(owner) || owner.includes('..')) {
    throw new GitHubValidationError('Invalid GitHub repository owner.');
  }
  return owner;
}

export function validateRepoName(repo: string): string {
  if (
    typeof repo !== 'string' ||
    !REPO_NAME_RE.test(repo) ||
    repo.includes('..') ||
    repo.toLowerCase().endsWith('.git')
  ) {
    throw new GitHubValidationError('Invalid GitHub repository name.');
  }
  return repo;
}

export function validateBranchName(branch: string): string {
  if (
    typeof branch !== 'string' ||
    branch.length < 1 ||
    branch.length > 200 ||
    CONTROL_CHAR_RE.test(branch) ||
    BRANCH_FORBIDDEN_RE.test(branch) ||
    branch.startsWith('-') ||
    branch.endsWith('.')
  ) {
    throw new GitHubValidationError('Invalid GitHub branch name.');
  }
  return branch;
}

export function validateGitSha(sha: string, label = 'Git SHA'): string {
  if (typeof sha !== 'string' || !SHA_RE.test(sha)) {
    throw new GitHubValidationError(`Invalid ${label}.`);
  }
  return sha.toLowerCase();
}

/**
 * Normalizes and validates repository-relative file paths against path traversal,
 * .git / .github/workflows writes, hidden dotfiles (except .debuggerzz/manifest.json),
 * control characters, and Windows reserved path segments.
 */
export function validateRepoFilePath(rawPath: string): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new GitHubValidationError('Repository file path is required.');
  }
  if (CONTROL_CHAR_RE.test(rawPath)) {
    throw new GitHubValidationError('Repository file path contains invalid control characters.');
  }

  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new GitHubValidationError('Repository file path must be relative.');
  }

  const segments = normalized.split('/');
  const resolved: string[] = [];

  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      throw new GitHubValidationError('Path traversal is not allowed in repository file paths.');
    }
    const lower = segment.toLowerCase();
    if (lower === '.git' || lower === '.github') {
      throw new GitHubValidationError(`Writing to ${segment}/ is not permitted.`);
    }
    if (WINDOWS_RESERVED_NAMES.has(lower.split('.')[0])) {
      throw new GitHubValidationError(`Reserved filename segment "${segment}" is not allowed.`);
    }
    resolved.push(segment);
  }

  if (resolved.length === 0) {
    throw new GitHubValidationError('Repository file path resolved to empty.');
  }

  const finalPath = resolved.join('/');
  if (finalPath.length > 500) {
    throw new GitHubValidationError('Repository file path exceeds 500 characters.');
  }

  // Allow only .debuggerzz/manifest.json (at root or under a configured prefix) as a dot-prefixed path.
  const isAllowedManifest =
    finalPath === '.debuggerzz/manifest.json' || finalPath.endsWith('/.debuggerzz/manifest.json');
  if (resolved.some((seg) => seg.startsWith('.')) && !isAllowedManifest) {
    throw new GitHubValidationError('Hidden dotfiles are not permitted except .debuggerzz/manifest.json.');
  }

  return finalPath;
}

export function validateRootPath(rawRootPath?: string | null): string {
  if (!rawRootPath || !rawRootPath.trim() || rawRootPath.trim() === '/') {
    return '';
  }
  const validated = validateRepoFilePath(rawRootPath);
  if (validated.startsWith('.')) {
    throw new GitHubValidationError('Repository root prefix cannot start with a dot.');
  }
  return validated;
}

export function isSupportedSolutionLanguage(language: string): language is GitHubSolutionLanguage {
  if (EXCLUDED_LANGUAGES.has(language)) return false;
  return Object.prototype.hasOwnProperty.call(SUPPORTED_SOLUTION_EXTENSIONS, language);
}

const LANGUAGE_ALIASES: Readonly<Record<string, GitHubSolutionLanguage>> = Object.freeze({
  cpp: 'cpp17',
  'c++': 'cpp17',
  'c++17': 'cpp17',
  cpp17: 'cpp17',
  c: 'c',
  java: 'java',
  py: 'python',
  python: 'python',
  python3: 'python',
  js: 'javascript',
  javascript: 'javascript',
  node: 'javascript',
  html: 'html',
  sql: 'sql',
});

/**
 * Normalizes client language aliases (e.g. "cpp" -> "cpp17", "js" -> "javascript")
 * while rejecting MCQ pseudo-languages and unsupported languages.
 */
export function normalizeSolutionLanguage(raw: unknown): GitHubSolutionLanguage {
  if (typeof raw !== 'string') {
    throw new GitHubValidationError('Solution language is required.');
  }
  const key = raw.trim().toLowerCase();
  if (EXCLUDED_LANGUAGES.has(key)) {
    throw new GitHubValidationError(`Language "${raw}" cannot be stored as a GitHub code solution.`);
  }
  const mapped = LANGUAGE_ALIASES[key];
  if (!mapped) {
    throw new GitHubValidationError(`Unsupported solution language for GitHub storage: ${raw}`);
  }
  return mapped;
}

/**
 * Builds the canonical repository path for a problem solution:
 *   [rootPath/]problems/{problemSlug}/solution.{ext}
 */
export function buildCanonicalSolutionPath(params: {
  problemSlug: string;
  language: string;
  rootPath?: string | null;
}): string {
  const slug = validateStrictSlug(params.problemSlug, 'problem slug');
  if (!isSupportedSolutionLanguage(params.language)) {
    throw new GitHubValidationError(`Unsupported solution language for GitHub storage: ${params.language}`);
  }
  const ext = SUPPORTED_SOLUTION_EXTENSIONS[params.language];
  const prefix = validateRootPath(params.rootPath);
  const relative = `problems/${slug}/solution.${ext}`;
  return validateRepoFilePath(prefix ? `${prefix}/${relative}` : relative);
}

export function buildSheetReadmePath(sheetSlug: string, rootPath?: string | null): string {
  const slug = validateStrictSlug(sheetSlug, 'sheet slug');
  const prefix = validateRootPath(rootPath);
  const relative = `sheets/${slug}/README.md`;
  return validateRepoFilePath(prefix ? `${prefix}/${relative}` : relative);
}

/**
 * Computes lowercase SHA-256 hex digest of UTF-8 source text for integrity verification.
 */
export function computeContentSha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * Constant-time verification of GitHub X-Hub-Signature-256 webhook header.
 */
export function verifyWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  webhookSecret: string
): boolean {
  if (!webhookSecret || webhookSecret.length < 16) {
    throw new GitHubAuthError('GitHub webhook secret is not properly configured.', 500);
  }
  if (!signatureHeader || typeof signatureHeader !== 'string' || !signatureHeader.startsWith('sha256=')) {
    return false;
  }

  const receivedHex = signatureHeader.slice(7).trim();
  if (receivedHex.length !== 64 || !/^[0-9a-f]{64}$/i.test(receivedHex)) {
    return false;
  }

  const expectedDigest = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest();
  const receivedDigest = Buffer.from(receivedHex, 'hex');

  if (expectedDigest.length !== receivedDigest.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedDigest, receivedDigest);
}
