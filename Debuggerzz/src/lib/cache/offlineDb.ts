import Dexie, { type Table } from 'dexie';
import type { ChatMessage } from '@/types/database';

// Define TS interfaces for Dexie tables
export interface CachedConversation {
  id: string;
  name: string | null;
  type: 'direct' | 'group';
  is_pinned?: boolean;
  created_at: string;
  updated_at: string;
  members?: any[];
}

export interface CachedMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string | null;
  attachment_type: ChatMessage['attachment_type'];
  attachment_link: string | null;
  reply_to_id: string | null;
  is_edited: boolean;
  is_pinned: boolean;
  deleted_for_everyone: boolean;
  created_at: string;
  updated_at: string;
  status?: 'sending' | 'sent' | 'error';
  temp_id?: string;
  reactions?: any[];
  reply_to?: any;
}

export interface CachedCourse {
  id: string;
  title: string;
  description: string | null;
  difficulty: string | null;
  thumbnail_url: string | null;
  tags?: string[];
  total_xp: number;
  lesson_count: number;
}

export interface CachedLesson {
  id: string;
  course_id: string;
  title: string;
  youtube_url: string | null;
  notes: string | null;
  xp_reward: number;
  sort_order: number;
}

export interface OutboxMessage {
  temp_id: string;
  conversation_id: string;
  content: string | null;
  attachment_type: string | null;
  attachment_link: string | null;
  reply_to_id: string | null;
  created_at: string;
}

export interface UserPreference {
  key: string;
  value: any;
}

export type LocalGitHubSyncStatus = 'pending' | 'syncing' | 'synced' | 'failed';

/**
 * Browser/device-local outbox record for pending GitHub solution synchronization.
 * IndexedDB does NOT automatically synchronize across devices.
 */
export interface GitHubSolutionOutboxRecord {
  local_id: string;
  /** Canonical logical key: `${problem_id}:${canonicalLanguage}` to prevent duplicates. */
  logical_key: string;
  problem_id: string;
  problem_slug: string;
  language: string;
  file_extension: string;
  source_code: string;
  sheet_slugs: string[];
  submission_id: string | null;
  battle_id: string | null;
  idempotency_key: string;
  sync_status: LocalGitHubSyncStatus;
  retry_count: number;
  next_retry_at: number | null;
  last_error: string | null;
  last_error_code: string | null;
  last_error_retryable: boolean;
  commit_sha: string | null;
  /** Monotonic revision counter so edits during an in-flight sync keep the item pending. */
  edit_revision: number;
  created_at: string;
  updated_at: string;
}

/**
 * Bounded per-device cache for fetched GitHub solutions (supports ETag conditional revalidation).
 */
export interface GitHubSolutionCacheRecord {
  /** `${problem_id}:${canonicalLanguage}` */
  cache_key: string;
  problem_id: string;
  problem_slug: string;
  language: string;
  file_path: string;
  etag: string | null;
  sha: string | null;
  source_code: string;
  size_bytes: number;
  updated_at: string;
}

// Scoped Dexie database subclass
export class SmartLearnOfflineDb extends Dexie {
  conversations!: Table<CachedConversation, string>;
  messages!: Table<CachedMessage, string>;
  courses!: Table<CachedCourse, string>;
  lessons!: Table<CachedLesson, string>;
  outbox!: Table<OutboxMessage, string>;
  user_preferences!: Table<UserPreference, string>;
  github_solution_outbox!: Table<GitHubSolutionOutboxRecord, string>;
  github_solution_cache!: Table<GitHubSolutionCacheRecord, string>;

  constructor(userId: string) {
    // Unique user-scoped database naming avoids cross-user data leakage
    super(`smartlearn_cache_${userId}`);

    this.version(1).stores({
      conversations: 'id, updated_at, is_pinned',
      messages: 'id, conversation_id, sender_id, created_at, updated_at, status',
      courses: 'id, difficulty',
      lessons: 'id, course_id, sort_order',
      outbox: 'temp_id, conversation_id, created_at',
      user_preferences: 'key',
    });

    // Version 2 preserves all v1 stores verbatim and adds GitHub outbox + solution cache.
    this.version(2)
      .stores({
        conversations: 'id, updated_at, is_pinned',
        messages: 'id, conversation_id, sender_id, created_at, updated_at, status',
        courses: 'id, difficulty',
        lessons: 'id, course_id, sort_order',
        outbox: 'temp_id, conversation_id, created_at',
        user_preferences: 'key',
        github_solution_outbox:
          'local_id, &logical_key, problem_id, language, sync_status, next_retry_at, updated_at, idempotency_key',
        github_solution_cache:
          'cache_key, problem_id, language, etag, updated_at',
      })
      .upgrade(() => {
        // Additive upgrade only: existing v1 records are automatically preserved untouched by Dexie.
      });
  }
}

// Cache Instances Map
const dbInstancesMap = new Map<string, SmartLearnOfflineDb>();

export function getOfflineDb(userId: string): SmartLearnOfflineDb {
  if (!userId) {
    throw new Error('User ID is required to instantiate offline IndexedDB');
  }

  let db = dbInstancesMap.get(userId);
  if (!db) {
    db = new SmartLearnOfflineDb(userId);
    dbInstancesMap.set(userId, db);
  }
  return db;
}

/**
 * Returns true if this user's local device IndexedDB holds unsynchronized GitHub solutions.
 * Useful for Phase 4 sign-out warnings before clearing local cache.
 */
export async function hasPendingGitHubSolutions(userId: string): Promise<boolean> {
  try {
    const db = getOfflineDb(userId);
    const count = await db.github_solution_outbox
      .where('sync_status')
      .anyOf('pending', 'syncing', 'failed')
      .count();
    return count > 0;
  } catch {
    return false;
  }
}

/**
 * Clears user offline cache database on sign out.
 * When preservePendingOutbox is true, chat/course caches and synced solution caches are cleared
 * while unsynced github_solution_outbox entries are preserved safely on this device.
 */
export async function clearOfflineCache(
  userId: string,
  options?: { preservePendingOutbox?: boolean }
): Promise<boolean> {
  try {
    const db = dbInstancesMap.get(userId) || new SmartLearnOfflineDb(userId);

    if (options?.preservePendingOutbox) {
      await db.transaction(
        'rw',
        [
          db.conversations,
          db.messages,
          db.courses,
          db.lessons,
          db.outbox,
          db.user_preferences,
          db.github_solution_cache,
        ],
        async () => {
          await Promise.all([
            db.conversations.clear(),
            db.messages.clear(),
            db.courses.clear(),
            db.lessons.clear(),
            db.outbox.clear(),
            db.user_preferences.clear(),
            db.github_solution_cache.clear(),
          ]);
        }
      );
      return true;
    }

    dbInstancesMap.delete(userId);
    await db.delete();
    console.log(`IndexedDB smartlearn_cache_${userId} deleted successfully.`);
    return true;
  } catch (err) {
    console.error(`Failed to clear IndexedDB for user ${userId}:`, err);
    return false;
  }
}
