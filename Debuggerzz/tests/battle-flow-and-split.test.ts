import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type * as BattleConfigMod from '../src/features/code-arena/lib/battleConfig';

const { resolveBattleParticipationMode } = (await import(
  new URL('../src/features/code-arena/lib/battleConfig.ts', import.meta.url).href
)) as typeof BattleConfigMod;

const bceRoot = process.cwd();

function readBceFile(relPath: string): string {
  return fs.readFileSync(path.join(bceRoot, relPath), 'utf8');
}

test('01. Sidebar and Navbar separate the 5 compiler/lab tools into Compilers & Labs', () => {
  const sidebar = readBceFile('src/components/layout/Sidebar.tsx');
  const navbar = readBceFile('src/components/layout/Navbar.tsx');

  for (const toolLabel of [
    'Compiler',
    'Node & Python Hub',
    'SQL + LaTeX Lab',
    'SQL Editor',
    'LaTeX Editor',
  ]) {
    assert.match(
      sidebar,
      new RegExp(`'${toolLabel.replace('+', '\\+')}':\\s*'Compilers & Labs'`),
      `Sidebar must group ${toolLabel} under Compilers & Labs`
    );
    assert.match(
      navbar,
      new RegExp(`'${toolLabel.replace('+', '\\+')}':\\s*'Compilers & Labs'`),
      `Navbar must group ${toolLabel} under Compilers & Labs`
    );
  }

  assert.match(sidebar, /'Code Arena':\s*'Coding'/);
  assert.match(sidebar, /'Coding Sheets':\s*'Coding'/);
  assert.match(sidebar, /'Compilers & Labs'/);
  assert.match(navbar, /'Compilers & Labs'/);
});

test('02. Code Arena home defaults to Upcoming and routes through instructions without 900ms stall', () => {
  const homeTsx = readBceFile('src/features/code-arena/components/CodeArenaClientHome.tsx');
  const instructionsPage = readBceFile('src/app/(dashboard)/code-arena/battles/[id]/instructions/page.tsx');
  const codeArenaPage = readBceFile('src/app/(dashboard)/code-arena/page.tsx');

  assert.match(homeTsx, /useState<BattleFilterTab>\('UPCOMING'\)/);
  assert.ok(homeTsx.includes('/instructions'), 'Card/join flow must link through instructions page');
  assert.ok(!homeTsx.includes('window.location.href ='), 'Join flow must use fast client router.push instead of full reload');
  assert.ok(!homeTsx.includes('900'), 'Artificial 900ms join delay must be removed');

  assert.ok(codeArenaPage.includes('team_mode'), 'CodeArenaPage must query team_mode');
  assert.ok(codeArenaPage.includes('max_team_size'), 'CodeArenaPage must query max_team_size');
  assert.ok(instructionsPage.includes('Proceed to Waiting Room'));
  assert.ok(instructionsPage.includes('Solo Battle Only'));
  assert.ok(instructionsPage.includes('/code-arena/battles/${battle.id}'));
});

test('03. resolveBattleParticipationMode disables team mode cleanly for solo or max<=1 battles', () => {
  assert.deepEqual(
    resolveBattleParticipationMode({ team_mode: false, min_team_size: 1, max_team_size: 4 }),
    { teamMode: false, minTeamSize: 1, maxTeamSize: 1, isTeamBattle: false }
  );
  assert.deepEqual(
    resolveBattleParticipationMode({ team_mode: true, min_team_size: 1, max_team_size: 1 }),
    { teamMode: false, minTeamSize: 1, maxTeamSize: 1, isTeamBattle: false }
  );
  assert.deepEqual(
    resolveBattleParticipationMode({ team_mode: true, min_team_size: 2, max_team_size: 4 }),
    { teamMode: true, minTeamSize: 2, maxTeamSize: 4, isTeamBattle: true }
  );
  assert.deepEqual(
    resolveBattleParticipationMode({ team_mode: true }),
    { teamMode: true, minTeamSize: 1, maxTeamSize: 4, isTeamBattle: true }
  );
});

test('04. Solo battles block Team registration on UI and server join/teams routes', () => {
  const modalTsx = readBceFile('src/features/code-arena/components/BattleRegistrationModal.tsx');
  const lobbyTsx = readBceFile('src/features/code-arena/components/BattleLobby.tsx');
  const wizardTsx = readBceFile('src/features/code-arena/components/CreateBattleWizard.tsx');
  const joinRoute = readBceFile('src/app/api/coding/battles/join/route.ts');
  const teamsRoute = readBceFile('src/app/api/coding/battles/[id]/teams/route.ts');

  assert.ok(modalTsx.includes('disabled={!isTeamBattle || loading}'));
  assert.ok(modalTsx.includes('Disabled (Solo battle)'));
  assert.ok(lobbyTsx.includes('resolveBattleParticipationMode(battle)'));
  assert.ok(wizardTsx.includes('min={Math.max(2, minTeamSize)}'));

  assert.ok(joinRoute.includes('TEAM_MODE_DISABLED'));
  assert.ok(joinRoute.includes('TEAM_FULL'));
  assert.ok(!teamsRoute.includes('status: 444'), 'Invalid HTTP 444 status must be replaced with 404');
  assert.ok(teamsRoute.includes('resolveBattleParticipationMode(battle)'));
});

test('05. BattleArenaClient provides Split | Terminal | Result workspace and optimistic switching', () => {
  const arenaClient = readBceFile('src/features/code-arena/components/BattleArenaClient.tsx');
  const globalLoader = readBceFile('src/components/GlobalButtonLoadingHandler.tsx');

  assert.match(arenaClient, /useState<'split' \| 'editor' \| 'results'>\('split'\)/);
  assert.ok(arenaClient.includes('code-workspace-body-split'));
  assert.ok(arenaClient.includes('Split'));
  assert.ok(arenaClient.includes('Terminal'));
  assert.ok(arenaClient.includes('Result'));
  assert.ok(arenaClient.includes('draftMemoryCacheRef'));
  assert.ok(globalLoader.includes('isExplicitSubmit'));
  assert.ok(!globalLoader.includes('3500'), '4s navigation lock delay must not remain');
});
