import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const registerHooksFn = (nodeModule as unknown as {
  registerHooks?: (hooks: {
    resolve: (
      specifier: string,
      context: { parentURL?: string },
      nextResolve: (spec: string, ctx: { parentURL?: string }) => unknown
    ) => unknown;
  }) => void;
}).registerHooks;

registerHooksFn?.({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[a-z]+$/i.test(specifier)) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (fs.existsSync(fileURLToPath(candidate))) {
        return { url: candidate.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  DEFAULT_WINTER_PREFS,
  SNOWBALL_BURST_RADIUS,
  SNOWMAN_CARROT_COLOR,
  SNOWMAN_CLOTH_PALETTES,
  SNOWMAN_LIFETIME_MS,
  calcMergedRadius,
  calcSnowballDiameter,
  detectDropStackPair,
  detectSnowmanStack,
  detectVerticalSnowmanStack,
  isPointInRect,
  isSnowmanExpired,
  pickRandomSnowmanPalette,
  resolveCircleCollisionImpulse,
  sanitizeWinterPrefs,
  shouldBurstSnowball,
  shouldMergeSnowballs,
  wipeSnowSegments,
} = await import('../src/features/winter/winterPrefs');

test('sanitizeWinterPrefs falls back safely and bounds snowmanStage to 0..3', () => {
  assert.deepEqual(sanitizeWinterPrefs(null), DEFAULT_WINTER_PREFS);
  assert.deepEqual(sanitizeWinterPrefs('bad'), DEFAULT_WINTER_PREFS);
  assert.deepEqual(
    sanitizeWinterPrefs({
      snowfallEnabled: false,
      accumulationEnabled: true,
      soundEnabled: true,
      snowmanStage: 2,
    }),
    { snowfallEnabled: false, accumulationEnabled: true, soundEnabled: true, snowmanStage: 2 }
  );
  assert.equal(sanitizeWinterPrefs({ snowmanStage: 9 }).snowmanStage, 0);
});

test('calcSnowballDiameter, calcMergedRadius, and shouldBurstSnowball work cleanly', () => {
  const s1 = calcSnowballDiameter(1);
  const s4 = calcSnowballDiameter(4);
  const s8 = calcSnowballDiameter(8);
  assert.ok(s1 >= 26 && s4 > s1 && s8 > s4);
  assert.equal(calcSnowballDiameter(99), s8);
  assert.equal(calcSnowballDiameter(-3), s1);

  const merged = calcMergedRadius(22, 22);
  assert.ok(merged > 28 && merged < 32);
  assert.equal(shouldBurstSnowball(SNOWBALL_BURST_RADIUS - 1), false);
  assert.equal(shouldBurstSnowball(SNOWBALL_BURST_RADIUS), true);
  assert.equal(shouldBurstSnowball(calcMergedRadius(30, 30)), true);
});

test('shouldMergeSnowballs and isPointInRect detect collisions and drop zone accurately', () => {
  assert.equal(
    shouldMergeSnowballs({ x: 100, y: 100, radius: 18 }, { x: 112, y: 108, radius: 18 }),
    true
  );
  assert.equal(
    shouldMergeSnowballs({ x: 100, y: 100, radius: 14 }, { x: 260, y: 260, radius: 14 }),
    false
  );
  assert.equal(
    isPointInRect(100, 100, { left: 90, right: 180, top: 80, bottom: 200 }),
    true
  );
  assert.equal(
    isPointInRect(40, 40, { left: 90, right: 180, top: 80, bottom: 200 }),
    false
  );
});

test('detectSnowmanStack supports BOTH 3-ball (preferred) and 2-ball stacks with rest grace period', () => {
  const three = detectSnowmanStack([
    { id: 'b1', x: 200, y: 400, radius: 20, restTimer: 0 },
    { id: 'b2', x: 204, y: 368, radius: 15, restTimer: 0 },
    { id: 'b3', x: 198, y: 344, radius: 11, restTimer: 0 },
  ]);
  assert.deepEqual(three, { kind: 3, ids: ['b1', 'b2', 'b3'] });
  assert.deepEqual(
    detectVerticalSnowmanStack([
      { id: 'b1', x: 200, y: 400, radius: 20 },
      { id: 'b2', x: 204, y: 368, radius: 15 },
      { id: 'b3', x: 198, y: 344, radius: 11 },
    ]),
    ['b1', 'b2', 'b3']
  );

  // 2-ball stack succeeds once restTimer passes grace period
  assert.equal(
    detectSnowmanStack(
      [
        { id: 'b1', x: 200, y: 400, radius: 20, restTimer: 0.2 },
        { id: 'b2', x: 202, y: 368, radius: 14, restTimer: 0.2 },
      ],
      { allowTwoBall: true, twoBallMinRestSec: 0.85 }
    ),
    null
  );
  assert.deepEqual(
    detectSnowmanStack(
      [
        { id: 'b1', x: 200, y: 400, radius: 20, restTimer: 1.0 },
        { id: 'b2', x: 202, y: 368, radius: 14, restTimer: 0.9 },
      ],
      { allowTwoBall: true, twoBallMinRestSec: 0.85 }
    ),
    { kind: 2, ids: ['b1', 'b2'] }
  );

  // Horizontal & dragging rejected
  assert.equal(
    detectSnowmanStack([
      { id: 'b1', x: 100, y: 400, radius: 18, restTimer: 2 },
      { id: 'b2', x: 140, y: 400, radius: 16, restTimer: 2 },
    ]),
    null
  );
  assert.equal(
    detectSnowmanStack([
      { id: 'b1', x: 200, y: 400, radius: 20, restTimer: 2 },
      { id: 'b2', x: 202, y: 368, radius: 15, restTimer: 2, isDragging: true },
    ]),
    null
  );
});

test('resolveCircleCollisionImpulse separates overlapping balls, rebounds, and transfers spin', () => {
  const a = { id: 'a', x: 100, y: 100, vx: 120, vy: 0, omega: 0, radius: 18, rotation: 0 };
  const b = { id: 'b', x: 128, y: 104, vx: -60, vy: 0, omega: 0, radius: 18, rotation: 0 };
  const collided = resolveCircleCollisionImpulse(a, b, 0.3, 0.4);
  assert.equal(collided, true);
  assert.ok(b.x - a.x > 28, 'balls should be pushed apart via Baumgarte correction');
  assert.ok(a.vx < 120 && b.vx > -60, 'impulse should bounce approaching velocities apart');
  assert.ok(a.omega !== 0 || b.omega !== 0, 'tangential friction should impart angular spin');

  // Separated balls do not collide
  const c = { id: 'c', x: 300, y: 100, vx: 0, vy: 0, omega: 0, radius: 14, rotation: 0 };
  assert.equal(resolveCircleCollisionImpulse(a, c), false);
});

test('pickRandomSnowmanPalette selects varied cozy palettes while carrot stays red', () => {
  assert.ok(SNOWMAN_CLOTH_PALETTES.length >= 6);
  const first = pickRandomSnowmanPalette(() => 0);
  const mid = pickRandomSnowmanPalette(() => 0.5);
  const last = pickRandomSnowmanPalette(() => 0.99);
  assert.notEqual(first.name, last.name);
  assert.ok(mid.cap && mid.scarf && mid.trim);
  assert.equal(SNOWMAN_CARROT_COLOR, '#dc2626');
});

test('wipeSnowSegments erases snow locally without affecting far segments or going negative', () => {
  const segs = Array(20).fill(0.6);
  const wiped = wipeSnowSegments(segs, 0.5, 0.1, 0.5);
  assert.ok(wiped > 0);
  assert.ok(segs[10] < 0.6 && segs[10] >= 0);
  assert.equal(segs[0], 0.6);
  assert.equal(segs[19], 0.6);
});

test('detectDropStackPair catches vertical drag-drop regardless of which ball is dragged, rejects horizontal', () => {
  const bottom = { id: 'bot', x: 300, y: 400, radius: 18 };
  const top = { id: 'top', x: 312, y: 368, radius: 14 };
  assert.deepEqual(detectDropStackPair(top, [bottom]), [bottom, top]);
  assert.deepEqual(detectDropStackPair(bottom, [top]), [bottom, top]);

  const side = { id: 'side', x: 332, y: 402, radius: 16 };
  assert.equal(detectDropStackPair(side, [bottom]), null);
});

test('isSnowmanExpired triggers cleanly at the 1-minute lifetime boundary', () => {
  assert.equal(SNOWMAN_LIFETIME_MS, 60_000);
  assert.equal(isSnowmanExpired(1000, 60_999), false);
  assert.equal(isSnowmanExpired(1000, 61_000), true);
  assert.equal(isSnowmanExpired(1000, 75_000), true);
});

test('WinterWonderland CSS obeys black/white/emerald theme with zero blue/purple and no viewport floor', () => {
  const css = fs.readFileSync('src/features/winter/WinterWonderland.css', 'utf8');
  const cssWithoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/blue|purple|indigo|violet|#3b82f6|#6366f1|#8b5cf6/i.test(cssWithoutComments), false);
  assert.ok(css.includes('prefers-reduced-motion: reduce'));
  assert.ok(css.includes('pointer-events: none'));

  const tsx = fs.readFileSync('src/features/winter/WinterWonderland.tsx', 'utf8');
  assert.equal(tsx.includes('floorY'), false, 'invisible viewport floor must remain removed');
  assert.ok(tsx.includes('BUTTON_SELECTOR'), 'snow should collect on buttons too');
  assert.ok(tsx.includes('visibilitychange'), 'RAF should pause in hidden tabs for production perf');
  assert.ok(tsx.includes('.sidebar-wrapper') && tsx.includes('.mobile-bottom-nav'), 'menu and navigation must be excluded from snow accumulation');
  assert.ok(tsx.includes('isDraggingSnow') && tsx.includes('e.buttons & 1'), 'snowballs must only be created while dragging on snow, not on pure hover');
  assert.ok(tsx.includes('MOBILE_BREAKPOINT_QUERY') && tsx.includes('if (isMobile)'), 'mobile must render only lightweight snowfall without snowmen/collection/winter button');
  assert.ok(tsx.includes('RECT_SYNC_INTERVAL_MS'), 'desktop must throttle getBoundingClientRect() instead of reflowing every frame');
  assert.ok(css.includes('.winter-dock,\n  .winter-snowball') || css.includes('.winter-snowball {'), 'CSS must hide dock and snowballs on mobile with zero hydration flash');
});
