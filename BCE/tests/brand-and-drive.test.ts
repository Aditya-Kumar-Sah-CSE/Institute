/**
 * tests/brand-and-drive.test.ts
 * Run with: node --experimental-strip-types --test tests/brand-and-drive.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type * as ClubUtilsMod from '../src/lib/club-utils';

const { resolvePlatformBrandName, sanitizeClubPhotoUrl } = (await import(
  new URL('../src/lib/club-utils.ts', import.meta.url).href
)) as typeof ClubUtilsMod;

test('resolvePlatformBrandName maps legacy Smart Learn defaults to Debuggerzz while preserving custom names', () => {
  assert.equal(resolvePlatformBrandName(null), 'Debuggerzz');
  assert.equal(resolvePlatformBrandName(''), 'Debuggerzz');
  assert.equal(resolvePlatformBrandName('Smart Learning'), 'Debuggerzz');
  assert.equal(resolvePlatformBrandName('SmartLearn'), 'Debuggerzz');
  assert.equal(resolvePlatformBrandName('Smart Learn Platform'), 'Debuggerzz');
  assert.equal(resolvePlatformBrandName('Debuggerzz'), 'Debuggerzz');
  assert.equal(resolvePlatformBrandName('BCE Coding Club'), 'BCE Coding Club');
});

test('sanitizeClubPhotoUrl converts Google Drive share URLs and keeps valid relative/remote URLs safe', () => {
  assert.equal(
    sanitizeClubPhotoUrl('https://drive.google.com/file/d/1AbCdEfGhIjK_987/view?usp=sharing'),
    'https://lh3.googleusercontent.com/d/1AbCdEfGhIjK_987=w720-rw'
  );
  assert.equal(
    sanitizeClubPhotoUrl('https://drive.google.com/open?id=1AbCdEfGhIjK_987', 1600),
    'https://lh3.googleusercontent.com/d/1AbCdEfGhIjK_987=w1600-rw'
  );
  assert.equal(sanitizeClubPhotoUrl('/images/debuggerzz-hero.png', 1600), '/images/debuggerzz-hero.png');
  assert.equal(sanitizeClubPhotoUrl('/icon-192x192.png', 256), '/icon-192x192.png');
  assert.equal(sanitizeClubPhotoUrl('//evil.example/img.png'), null);
  assert.equal(sanitizeClubPhotoUrl('javascript:alert(1)'), null);
});

