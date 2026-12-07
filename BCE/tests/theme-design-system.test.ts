import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const bceRoot = process.cwd();

function readBceFile(relPath: string): string {
  return fs.readFileSync(path.join(bceRoot, relPath), 'utf8');
}

test('01. Light & Dark design tokens match exact specification in variables.css', () => {
  const varsCss = readBceFile('src/styles/variables.css');

  // Light Mode palette
  for (const hex of ['#FFFFFF', '#F8FAF9', '#111827', '#64748B', '#15803D', '#166534', '#E5E7EB', '#F0FDF4']) {
    assert.match(varsCss, new RegExp(hex, 'i'), `Missing Light Mode color token ${hex}`);
  }

  // Dark Mode palette
  for (const hex of ['#090909', '#151515', '#1C1C1C', '#A1A1AA', '#22C55E', '#16A34A', '#292929']) {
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

  assert.ok(globalsCss.includes('var(--scrollbar-thumb)'), 'Global scrollbar must be theme-aware');
  assert.ok(!notifCss.includes('rgba(15, 23, 42, 0.95)'), 'Notification dropdown must adapt to light/dark themes');
  assert.ok(!sqlCss.includes('#090d16'), 'SQLEditor.css must use semantic background tokens');
  assert.ok(upcomingTsx.includes('minmax(min(100%, 280px), 1fr)'), 'UpcomingContestsAlert grid must not overflow 360px screens');
  assert.ok(compilerTsx.includes('compiler-explorer-aside'), 'PersonalCompiler must use responsive CSS width classes');
});

