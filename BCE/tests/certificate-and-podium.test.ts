/**
 * tests/certificate-and-podium.test.ts
 * Verifies PremiumCertificateSvg layout guarantees (permanent Debuggerzz logo on left,
 * optional partner logo on right, auto-scaled typography, no overlapping glyphs) and
 * LeaderboardPodium formatting utilities.
 *
 * Run with: node --experimental-strip-types --test tests/certificate-and-podium.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const certPath = path.resolve('src/features/code-arena/components/PremiumCertificateSvg.tsx');
const certSource = fs.readFileSync(certPath, 'utf8');

const exporterPath = path.resolve('src/lib/utils/certificateExporter.ts');
const exporterSource = fs.readFileSync(exporterPath, 'utf8');

const celebratorPath = path.resolve('src/components/shared/LeaderboardCelebration.tsx');
const celebratorSource = fs.readFileSync(celebratorPath, 'utf8');

test('PremiumCertificateSvg permanently anchors Debuggerzz logo on Top-Left and places partner logo on Top-Right', () => {
  // Debuggerzz circular asset present in repo and referenced unconditionally inside <g> (not gated by organizerLogo)
  assert.ok(fs.existsSync(path.resolve('public/images/debuggerzz-logo.png')));
  assert.match(certSource, /href="\/images\/debuggerzz-logo\.png"/);
  assert.match(certSource, /TOP-LEFT: PERMANENT DEBUGGERZZ CLUB LOGO/);
  assert.match(certSource, /TOP-RIGHT: PARTNER \/ OTHER LOGO/);

  // Ensure left logo renders outside any `organizerLogo ? ...` ternary branch
  const leftLogoIdx = certSource.indexOf('/images/debuggerzz-logo.png');
  const rightLogoCondIdx = certSource.indexOf('{organizerLogo ? (');
  assert.ok(leftLogoIdx > 0 && rightLogoCondIdx > leftLogoIdx, 'Left Debuggerzz logo must render unconditionally before optional right partner logo');
  assert.match(certSource, /href=\{organizerLogo\}[\s\S]*?x="974"/, 'Partner logo must render in Top-Right coordinates (x=974)');
});

test('PremiumCertificateSvg avoids overlapping title diamonds and supports dynamic name sizing', () => {
  assert.doesNotMatch(certSource, /cx="-105"/, 'Old colliding diamond/dot ornaments near subtitle must not be present');
  assert.match(certSource, /displayName\.length > 26 \? 38 : displayName\.length > 18 \? 44 : 52/);
});

test('certificateExporter supports inline image embedding for both raster and SVG vector downloads', () => {
  assert.match(exporterSource, /export async function downloadSvgAsVector/);
  assert.match(exporterSource, /await inlineSvgImages\(clone\)/);
  assert.match(exporterSource, /width = 1800/);
  assert.match(exporterSource, /height = 1200/);
});

test('LeaderboardCelebration includes corner party poppers, flyers, and reduced-motion guard', () => {
  assert.match(celebratorSource, /prefers-reduced-motion: reduce/);
  assert.match(celebratorSource, /FLYER_GLYPHS/);
  assert.match(celebratorSource, /lbPopperLeft/);
  assert.match(celebratorSource, /lbPopperRight/);
  assert.match(celebratorSource, /pointerEvents: 'none'/);
});

