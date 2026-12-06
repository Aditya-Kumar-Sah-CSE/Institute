/**
 * tests/super-admin-status.test.ts
 * Run with: node --experimental-strip-types --test tests/super-admin-status.test.ts
 *
 * Verifies canonical profile status='active' enforcement and fail-closed lookup
 * behavior in requireSuperAdmin() and requireAdmin().
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type * as SuperAdminMod from '../src/lib/super-admin';

const nodeModule = (await import('node:module')) as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (specifier: string, context?: { parentURL?: string }) => { url: string }
    ) => { url: string };
  }) => void;
};

if (typeof nodeModule.registerHooks === 'function') {
  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === './role-utils' && context.parentURL?.endsWith('/super-admin.ts')) {
        return nextResolve('./role-utils.ts', context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const { requireAdmin, requireSuperAdmin } = (await import(
  new URL('../src/lib/super-admin.ts', import.meta.url).href
)) as typeof SuperAdminMod;

const INACTIVE_STATUSES = ['pending', 'rejected', 'suspended', 'approved', '', null, undefined] as const;

test('requireSuperAdmin and requireAdmin reject unauthenticated callers cleanly', async () => {
  for (const guard of [requireSuperAdmin, requireAdmin]) {
    await assert.rejects(
      () =>
        guard({
          getAuthUser: async () => ({ user: null, error: null }),
          getProfile: async () => ({ role: 'super_admin', status: 'active' }),
        }),
      (err: unknown) => {
        const e = err as { status?: number; code?: string };
        return e.status === 401 && e.code === 'UNAUTHENTICATED';
      }
    );
  }
});

test('requireSuperAdmin and requireAdmin fail closed on DB error or missing profile even for SUPER_ADMIN_EMAIL', async () => {
  const prevOwnerEmail = process.env.SUPER_ADMIN_EMAIL;
  process.env.SUPER_ADMIN_EMAIL = 'owner@example.com';

  try {
    for (const guard of [requireSuperAdmin, requireAdmin]) {
      await assert.rejects(
        () =>
          guard({
            getAuthUser: async () => ({
              user: { id: 'owner-1', email: 'owner@example.com' },
            }),
            getProfile: async () => {
              throw new Error('Supabase connection failed');
            },
          }),
        (err: unknown) => {
          const e = err as { status?: number; code?: string };
          return e.status === 503 && e.code === 'PROFILE_LOOKUP_FAILED';
        }
      );

      await assert.rejects(
        () =>
          guard({
            getAuthUser: async () => ({
              user: { id: 'owner-1', email: 'owner@example.com' },
            }),
            getProfile: async () => null,
          }),
        (err: unknown) => {
          const e = err as { status?: number; code?: string };
          return e.status === 403 && e.code === 'PROFILE_NOT_FOUND';
        }
      );
    }
  } finally {
    if (prevOwnerEmail === undefined) delete process.env.SUPER_ADMIN_EMAIL;
    else process.env.SUPER_ADMIN_EMAIL = prevOwnerEmail;
  }
});

test('requireSuperAdmin and requireAdmin block all non-active statuses including SUPER_ADMIN_EMAIL', async () => {
  const prevOwnerEmail = process.env.SUPER_ADMIN_EMAIL;
  process.env.SUPER_ADMIN_EMAIL = 'owner@example.com';

  try {
    for (const statusVal of INACTIVE_STATUSES) {
      await assert.rejects(
        () =>
          requireSuperAdmin({
            getAuthUser: async () => ({
              user: { id: 'owner-1', email: 'owner@example.com' },
            }),
            getProfile: async () => ({ role: 'super_admin', status: statusVal }),
          }),
        (err: unknown) => {
          const e = err as { status?: number; code?: string };
          return e.status === 403 && e.code === 'ACCOUNT_INACTIVE';
        }
      );

      await assert.rejects(
        () =>
          requireAdmin({
            getAuthUser: async () => ({
              user: { id: 'admin-1', email: 'admin@example.com' },
            }),
            getProfile: async () => ({ role: 'admin', status: statusVal }),
          }),
        (err: unknown) => {
          const e = err as { status?: number; code?: string };
          return e.status === 403 && e.code === 'ACCOUNT_INACTIVE';
        }
      );
    }
  } finally {
    if (prevOwnerEmail === undefined) delete process.env.SUPER_ADMIN_EMAIL;
    else process.env.SUPER_ADMIN_EMAIL = prevOwnerEmail;
  }
});

test('requireSuperAdmin and requireAdmin permit active authorized roles and block active students', async () => {
  const prevOwnerEmail = process.env.SUPER_ADMIN_EMAIL;
  process.env.SUPER_ADMIN_EMAIL = 'owner@example.com';

  try {
    const owner = await requireSuperAdmin({
      getAuthUser: async () => ({
        user: { id: 'owner-1', email: 'owner@example.com' },
      }),
      getProfile: async () => ({ role: 'admin', status: 'active' }),
    });
    assert.equal(owner.status, 'active');

    const admin = await requireAdmin({
      getAuthUser: async () => ({
        user: { id: 'admin-1', email: 'admin@example.com' },
      }),
      getProfile: async () => ({ role: 'admin', status: 'ACTIVE' }),
    });
    assert.equal(admin.role, 'admin');
    assert.equal(admin.status, 'active');

    await assert.rejects(
      () =>
        requireAdmin({
          getAuthUser: async () => ({
            user: { id: 'student-1', email: 'student@example.com' },
          }),
          getProfile: async () => ({ role: 'student', status: 'active' }),
        }),
      (err: unknown) => {
        const e = err as { status?: number; code?: string };
        return e.status === 403 && e.code === 'FORBIDDEN_ADMIN_ONLY';
      }
    );
  } finally {
    if (prevOwnerEmail === undefined) delete process.env.SUPER_ADMIN_EMAIL;
    else process.env.SUPER_ADMIN_EMAIL = prevOwnerEmail;
  }
});
