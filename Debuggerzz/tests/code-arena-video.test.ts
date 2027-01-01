/**
 * tests/code-arena-video.test.ts
 * Run with: node --test tests/code-arena-video.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file://') &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      const candidate = path.resolve(path.dirname(parentPath), `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const yt = await import('../src/features/code-arena/utils/youtube');

test('parseYouTubeVideoUrl handles standard, short, embed, shorts, live, and timestamp URLs', () => {
  const std = yt.parseYouTubeVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=95');
  assert.ok(std);
  assert.equal(std.videoId, 'dQw4w9WgXcQ');
  assert.equal(std.startSeconds, 95);
  assert.equal(std.embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&start=95');
  assert.equal(std.watchUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=95');

  const shortUrl = yt.parseYouTubeVideoUrl('https://youtu.be/abcDEF12345?t=1m30s');
  assert.ok(shortUrl);
  assert.equal(shortUrl.videoId, 'abcDEF12345');
  assert.equal(shortUrl.startSeconds, 90);

  assert.equal(yt.parseYouTubeVideoUrl('https://www.youtube.com/embed/abcDEF12345')?.videoId, 'abcDEF12345');
  assert.equal(yt.parseYouTubeVideoUrl('https://www.youtube.com/shorts/abcDEF12345')?.videoId, 'abcDEF12345');
  assert.equal(yt.parseYouTubeVideoUrl('https://www.youtube.com/live/abcDEF12345')?.videoId, 'abcDEF12345');
});

test('parseYouTubeVideoUrl rejects unsafe schemes, non-YouTube hosts, and invalid IDs', () => {
  assert.equal(yt.parseYouTubeVideoUrl('javascript:alert(1)'), null);
  assert.equal(yt.parseYouTubeVideoUrl('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(yt.parseYouTubeVideoUrl('https://youtube.com/watch?v=short'), null);
  assert.equal(yt.parseYouTubeVideoUrl(''), null);
  assert.equal(yt.parseYouTubeVideoUrl(null), null);
});

test('buildProblemVideoViewerPath safely encodes problemId and optional sheetId', () => {
  assert.equal(yt.buildProblemVideoViewerPath('prob-1'), '/code-arena/problems/prob-1/video');
  assert.equal(
    yt.buildProblemVideoViewerPath('prob-1', 'sheet-123'),
    '/code-arena/problems/prob-1/video?sheet=sheet-123'
  );
});

test('Video tab replaces old modal while keeping battle embargo and popup-block handling', () => {
  const editor = fs.readFileSync('src/features/code-arena/components/CodeEditor.tsx', 'utf8');
  const stmt = fs.readFileSync('src/features/code-arena/components/ProblemStatementRenderer.tsx', 'utf8');
  const panel = fs.readFileSync('src/features/code-arena/components/ConsoleVideoPanel.tsx', 'utf8');
  const viewer = fs.readFileSync('src/app/(dashboard)/code-arena/problems/[id]/video/page.tsx', 'utf8');

  assert.ok(editor.includes("type ConsoleTab = 'output' | 'error' | 'input' | 'tests' | 'video';"));
  assert.ok(editor.lastIndexOf("setActiveTab('video')") > editor.lastIndexOf("setActiveTab('tests')"));
  assert.ok(editor.includes('code-arena:open-video-solution'));
  assert.ok(editor.includes('!battleAiLocked'));
  assert.ok(editor.includes('ConsoleVideoPanel'));

  assert.equal(stmt.includes('showVideoSolution'), false, 'old Video Solution modal state should be removed');
  assert.equal(stmt.includes('code-arena:open-video-solution'), false, 'old modal event listener should be removed');

  assert.ok(panel.includes('popupBlocked'), 'popup blocker fallback must be handled');
  assert.ok(panel.includes('onPointerDown={handleResizePointerDown}'), 'draggable resize bar required');
  assert.ok(panel.includes('No video solution available'), 'missing video empty state required');
  assert.ok(panel.includes('key={`${problemId}:${parsedVideo.videoId}`}'), 'iframe must remount cleanly on problem change');

  assert.ok(viewer.includes('coding_battle_problems'), 'dedicated video tab must enforce battle embargo');
  assert.ok(viewer.includes('parseYouTubeVideoUrl'), 'viewer must reuse shared YouTube helper');
});
