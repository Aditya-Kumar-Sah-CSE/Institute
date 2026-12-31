import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const bceRoot = process.cwd();

function readBceFile(relPath: string): string {
  return fs.readFileSync(path.join(bceRoot, relPath), 'utf8');
}

test('01. Light & Dark design tokens match exact specification in variables.css and dark mode is default', () => {
  const varsCss = readBceFile('src/styles/variables.css');
  const layoutTsx = readBceFile('src/app/layout.tsx');

  // Dark Mode must be default on both ThemeProvider and :root (zero white flash)
  assert.match(layoutTsx, /defaultTheme="dark"/, 'Root layout must default ThemeProvider to dark mode');
  assert.match(varsCss, /:root,\s*\[data-theme='dark'\]/, ':root must define dark theme tokens to prevent flash');

  // Soft Light Mode palette
  for (const hex of ['#F3F4F1', '#FFFFFF', '#E9EBE7', '#202522', '#69716B', '#DDE1DC', '#15803D', '#166534', '#E8F4EC']) {
    assert.match(varsCss, new RegExp(hex, 'i'), `Missing Light Mode color token ${hex}`);
  }

  // Refined Charcoal Dark Mode palette
  for (const hex of ['#101211', '#181B19', '#202422', '#F4F6F4', '#A3ACA6', '#22C55E', '#16A34A', '#2C312E']) {
    assert.match(varsCss, new RegExp(hex, 'i'), `Missing Dark Mode color token ${hex}`);
  }

  // Required semantic tokens
  for (const token of [
    '--background',
    '--foreground',
    '--card',
    '--card-foreground',
    '--primary',
    '--primary-foreground',
    '--secondary',
    '--muted',
    '--muted-foreground',
    '--border',
    '--success',
    '--warning',
    '--destructive',
    '--ring',
  ]) {
    assert.ok(varsCss.includes(token), `Missing semantic token ${token}`);
  }

  // Navy dark-theme / neon cyan & purple colors removed
  assert.ok(!varsCss.includes('#14172b'), 'Legacy mobile navy OLED override #14172b should be removed');
  assert.ok(!varsCss.includes('#00f0ff'), 'Legacy neon cyan #00f0ff should not appear in variables.css');
  assert.ok(!varsCss.includes('#b14eff'), 'Legacy neon purple #b14eff should not appear in variables.css');
});

test('02. UI primitives consume semantic tokens without cyan/purple neon regressions', () => {
  const buttonCss = readBceFile('src/components/ui/Button.css');
  const cardCss = readBceFile('src/components/ui/Card.css');
  const cardTsx = readBceFile('src/components/ui/Card.tsx');
  const inputCss = readBceFile('src/components/ui/Input.css');
  const modalCss = readBceFile('src/components/ui/Modal.css');

  for (const css of [buttonCss, cardCss, inputCss, modalCss]) {
    assert.ok(!css.includes('0, 240, 255'), 'Unexpected neon cyan rgba shadow/border in primitive CSS');
    assert.ok(!css.includes('--gradient-button'), 'Gradient button token removed from UI primitives');
  }

  assert.ok(buttonCss.includes('var(--primary)'), 'Button must use --primary');
  assert.ok(modalCss.includes('var(--bg-modal)'), 'Modal must use --bg-modal');
  assert.ok(!cardTsx.includes("neonColor = 'cyan'"), 'Card must not default neonColor to cyan');
  assert.ok(fs.existsSync(path.join(bceRoot, 'src/components/ui/Badge.tsx')));
  assert.ok(fs.existsSync(path.join(bceRoot, 'src/components/ui/Tabs.tsx')));
  assert.ok(fs.existsSync(path.join(bceRoot, 'src/components/ui/Alert.tsx')));
});

test('03. Code Arena Home follows required section hierarchy, filters, and green CTAs', () => {
  const homeTsx = readBceFile('src/features/code-arena/components/CodeArenaClientHome.tsx');
  const arenaCss = readBceFile('src/features/code-arena/components/CodeArena.css');

  const headingIdx = homeTsx.indexOf('arena-hero-header');
  const filtersIdx = homeTsx.indexOf('arena-filters-bar');
  const joinIdx = homeTsx.indexOf('arena-invitation-container');
  const battlesIdx = homeTsx.indexOf('id="battles-section"');
  const upcomingAlertIdx = homeTsx.indexOf('<UpcomingContestsAlert />');

  assert.ok(headingIdx > 0 && filtersIdx > headingIdx, 'Filters must follow Arena heading + Create Battle CTA');
  assert.ok(joinIdx > filtersIdx, 'Join Battle must follow filters');
  assert.ok(battlesIdx > joinIdx, 'Active & Recent Contests must follow Join Battle');
  assert.ok(upcomingAlertIdx > battlesIdx, 'UpcomingContestsAlert must follow Active & Recent Contests');

  for (const tabLabel of ['All Battles', 'Live', 'Upcoming', 'Completed', 'Your Battles']) {
    assert.ok(homeTsx.includes(tabLabel), `Missing battle filter label: ${tabLabel}`);
  }

  assert.ok(
    !homeTsx.includes('linear-gradient(135deg, var(--neon-cyan), var(--neon-purple))'),
    'Code Arena Home should not render cyan/purple gradient buttons'
  );
  assert.ok(!arenaCss.includes('rgba(20, 20, 25'), 'Dark-only rgba(20,20,25) card backgrounds removed from CodeArena.css');
  assert.ok(arenaCss.includes('var(--primary)'), 'CodeArena.css must consume semantic --primary tokens');
});

test('04. Light-mode regressions and mobile breakpoints are cleanly fixed', () => {
  const globalsCss = readBceFile('src/app/globals.css');
  const notifCss = readBceFile('src/components/layout/NotificationBell.css');
  const sqlCss = readBceFile('src/components/sql/SQLEditor.css');
  const upcomingTsx = readBceFile('src/features/code-arena/components/contests/UpcomingContestsAlert.tsx');
  const compilerTsx = readBceFile('src/features/code-arena/components/PersonalCompiler.tsx');

  assert.ok(
    globalsCss.includes('var(--scrollbar-thumb)') || globalsCss.includes('scrollbar-width: none'),
    'Global scrollbar must be theme-aware or globally hidden'
  );
  assert.ok(!notifCss.includes('rgba(15, 23, 42, 0.95)'), 'Notification dropdown must adapt to light/dark themes');
  assert.ok(!sqlCss.includes('#090d16'), 'SQLEditor.css must use semantic background tokens');
  assert.ok(upcomingTsx.includes('minmax(min(100%, 280px), 1fr)'), 'UpcomingContestsAlert grid must not overflow 360px screens');
  assert.ok(compilerTsx.includes('compiler-explorer-aside'), 'PersonalCompiler must use responsive CSS width classes');
});

test('05. Global CSS sheets, landing CMS, and public viewers are token-unified without navy/cyan gradients', () => {
  const exploreCss = readBceFile('src/app/components/ExploreSheet.css');
  const landingCmsCss = readBceFile('src/app/super-admin/landing/landing-cms.css');
  const roadmapCss = readBceFile('src/features/code-arena/components/roadmap/RoadmapSheet.css');
  const sqlCss = readBceFile('src/features/code-arena/components/sql-sheet/SqlSheet.css');
  const tcsCss = readBceFile('src/features/code-arena/components/tcs-prep/TcsPrepSheet.css');
  const publicSheetTsx = readBceFile('src/app/(public)/share/sheet/[slug]/PublicSheetViewer.tsx');
  const verifyCertTsx = readBceFile('src/app/(public)/verify/certificate/[id]/page.tsx');

  for (const [label, src] of [
    ['ExploreSheet.css', exploreCss],
    ['landing-cms.css', landingCmsCss],
    ['RoadmapSheet.css', roadmapCss],
    ['SqlSheet.css', sqlCss],
    ['TcsPrepSheet.css', tcsCss],
    ['PublicSheetViewer.tsx', publicSheetTsx],
    ['verify/certificate/[id]/page.tsx', verifyCertTsx],
  ] as const) {
    assert.ok(!src.includes('#00f0ff'), `${label} must not contain #00f0ff`);
    assert.ok(!src.includes('#06b6d4'), `${label} must not contain #06b6d4`);
    assert.ok(!src.includes('rgba(15, 23, 42'), `${label} must not contain dark-only navy rgba(15, 23, 42)`);
    assert.ok(!src.includes('#090d16'), `${label} must not contain #090d16`);
  }

  assert.ok(verifyCertTsx.includes("background: 'var(--background)'"), 'Certificate verification page must use semantic --background');
  assert.ok(publicSheetTsx.includes("background: 'var(--primary)'"), 'Public sheet viewer must use semantic --primary green CTA');
});

