export type GitHubErrorCode =
  | 'GITHUB_CONFIG_ERROR'
  | 'GITHUB_AUTH_ERROR'
  | 'GITHUB_PERMISSION_ERROR'
  | 'GITHUB_RATE_LIMIT'
  | 'GITHUB_CONFLICT'
  | 'GITHUB_NOT_FOUND'
  | 'GITHUB_VALIDATION_ERROR'
  | 'GITHUB_API_ERROR'
  | 'GITHUB_TIMEOUT'
  | 'PUBLIC_REPO_ACK_REQUIRED'
  | 'BATTLE_EMBARGO_ACTIVE'
  | 'COMMIT_OUTCOME_UNCERTAIN'
  | 'PREVIOUS_BATCH_DID_NOT_COMMIT';

const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const GH_TOKEN_RE = /\b(gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{20,})\b/g;
const PEM_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

/**
 * Strips tokens, private keys, and excessive detail before storing or returning GitHub error text.
 */
export function sanitizeGitHubErrorMessage(message: unknown, fallback = 'GitHub API request failed.'): string {
  if (typeof message !== 'string') return fallback;
  const cleaned = message
    .replace(PEM_RE, '[REDACTED_PRIVATE_KEY]')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(GH_TOKEN_RE, '[REDACTED_GITHUB_TOKEN]')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  return cleaned.length > 240 ? `${cleaned.slice(0, 237)}...` : cleaned;
}

export class GitHubError extends Error {
  readonly code: GitHubErrorCode;
  readonly status: number;
  readonly isRetryable: boolean;
  readonly retryAfterSeconds?: number;
  readonly safeToRetryWithNewKey: boolean;

  constructor(
    message: string,
    options: {
      code?: GitHubErrorCode;
      status?: number;
      isRetryable?: boolean;
      retryAfterSeconds?: number;
      safeToRetryWithNewKey?: boolean;
      cause?: unknown;
    } = {}
  ) {
    super(sanitizeGitHubErrorMessage(message), options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'GitHubError';
    this.code = options.code ?? 'GITHUB_API_ERROR';
    this.status = options.status ?? 502;
    this.isRetryable = options.isRetryable ?? false;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.safeToRetryWithNewKey = options.safeToRetryWithNewKey === true;
  }
}

export class GitHubConfigError extends GitHubError {
  constructor(message: string) {
    super(message, { code: 'GITHUB_CONFIG_ERROR', status: 500, isRetryable: false });
    this.name = 'GitHubConfigError';
  }
}

export class GitHubAuthError extends GitHubError {
  constructor(message: string, status = 401) {
    super(message, { code: 'GITHUB_AUTH_ERROR', status, isRetryable: false });
    this.name = 'GitHubAuthError';
  }
}

export class GitHubPermissionError extends GitHubError {
  constructor(message: string, status = 403) {
    super(message, { code: 'GITHUB_PERMISSION_ERROR', status, isRetryable: false });
    this.name = 'GitHubPermissionError';
  }
}

export class GitHubRateLimitError extends GitHubError {
  readonly resetAt: number | null;

  constructor(
    message: string,
    options: {
      retryAfterSeconds?: number;
      resetAt?: number | null;
      status?: number;
      safeToRetryWithNewKey?: boolean;
    } = {}
  ) {
    super(message, {
      code: 'GITHUB_RATE_LIMIT',
      status: options.status ?? 429,
      isRetryable: true,
      retryAfterSeconds: options.retryAfterSeconds,
      safeToRetryWithNewKey: options.safeToRetryWithNewKey,
    });
    this.name = 'GitHubRateLimitError';
    this.resetAt = options.resetAt ?? null;
  }
}

export class GitHubConflictError extends GitHubError {
  constructor(
    message: string,
    options: { code?: GitHubErrorCode; status?: number; safeToRetryWithNewKey?: boolean } = {}
  ) {
    super(message, {
      code: options.code ?? 'GITHUB_CONFLICT',
      status: options.status ?? 409,
      isRetryable: false,
      safeToRetryWithNewKey: options.safeToRetryWithNewKey,
    });
    this.name = 'GitHubConflictError';
  }
}

export class GitHubNotFoundError extends GitHubError {
  constructor(message: string) {
    super(message, { code: 'GITHUB_NOT_FOUND', status: 404, isRetryable: false });
    this.name = 'GitHubNotFoundError';
  }
}

export class GitHubValidationError extends GitHubError {
  constructor(message: string) {
    super(message, { code: 'GITHUB_VALIDATION_ERROR', status: 400, isRetryable: false });
    this.name = 'GitHubValidationError';
  }
}

