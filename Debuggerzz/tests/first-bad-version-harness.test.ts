/**
 * tests/first-bad-version-harness.test.ts
 * Run with: node --test tests/first-bad-version-harness.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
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

const { wrapCodeWithHarness, detectUnsupportedManualHarness } = await import('../src/features/code-arena/harness');

const FBV_SIG = {
  name: 'firstBadVersion',
  manual: true,
  params: [
    { name: 'n', type: 'integer' },
    { name: 'bad', type: 'integer' },
  ],
  return: { type: 'integer' },
};

test('C++ First Bad Version injects isBadVersion despite header comment and passes 1 arg', () => {
  const userCpp = `// The API isBadVersion is defined for you.
// bool isBadVersion(int version);

class Solution {
public:
    int firstBadVersion(int n) {
        int l = 1, r = n;
        while (l <= r) {
            int m = l + (r - l) / 2;
            if (isBadVersion(m)) r = m - 1;
            else l = m + 1;
        }
        return l;
    }
};`;

  const wrapped = wrapCodeWithHarness(userCpp, FBV_SIG, 'cpp17');
  assert.match(wrapped, /static bool isBadVersion\(int version\)/);
  assert.match(wrapped, /sol\.firstBadVersion\(arg0\);/);
  assert.doesNotMatch(wrapped, /sol\.firstBadVersion\(arg0,\s*arg1\)/);
  assert.match(wrapped, /__debuggerzz_bad_version = static_cast<long long>\(arg1\);/);
});

test('C First Bad Version injects isBadVersion and calls free function firstBadVersion(arg0)', () => {
  const userC = `// The API isBadVersion is defined for you.
// bool isBadVersion(int version);

int firstBadVersion(int n) {
    int l = 1, r = n;
    while (l <= r) {
        int m = l + (r - l) / 2;
        if (isBadVersion(m)) r = m - 1;
        else l = m + 1;
    }
    return l;
}`;

  const wrapped = wrapCodeWithHarness(userC, FBV_SIG, 'c');
  assert.match(wrapped, /static bool isBadVersion\(int version\)/);
  assert.match(wrapped, /int res = firstBadVersion\(arg0\);/);
  assert.doesNotMatch(wrapped, /sol\.firstBadVersion/);
});

test('Java First Bad Version defines VersionControl base class despite javadoc comment and passes 1 arg', () => {
  const userJava = `/* The isBadVersion API is defined in the parent class VersionControl.
      boolean isBadVersion(int version); */

public class Solution extends VersionControl {
    public int firstBadVersion(int n) {
        int l = 1, r = n;
        while (l <= r) {
            int m = l + (r - l) / 2;
            if (isBadVersion(m)) r = m - 1;
            else l = m + 1;
        }
        return l;
    }
}`;

  const wrapped = wrapCodeWithHarness(userJava, FBV_SIG, 'java');
  assert.match(wrapped, /class VersionControl/);
  assert.match(wrapped, /boolean isBadVersion\(int version\)/);
  assert.match(wrapped, /class Solution extends VersionControl/);
  assert.doesNotMatch(wrapped, /public class Solution/);
  assert.match(wrapped, /sol\.firstBadVersion\(arg0\);/);
});

test('JavaScript First Bad Version executes LeetCode factory starter code accurately', () => {
  const userJs = `/**
 * isBadVersion = function(version) { ... };
 */
var solution = function(isBadVersion) {
    return function(n) {
        let l = 1, r = n;
        while (l <= r) {
            const m = l + Math.floor((r - l) / 2);
            if (isBadVersion(m)) r = m - 1;
            else l = m + 1;
        }
        return l;
    };
};`;

  const wrapped = wrapCodeWithHarness(userJs, FBV_SIG, 'javascript');
  assert.match(wrapped, /function isBadVersion\(version\)/);

  const out1 = execFileSync(process.execPath, ['-e', wrapped], {
    input: 'n = 5, bad = 4',
    encoding: 'utf8',
  }).trim();
  assert.equal(JSON.parse(out1).ret, 4);

  const out2 = execFileSync(process.execPath, ['-e', wrapped], {
    input: 'n = 1, bad = 1',
    encoding: 'utf8',
  }).trim();
  assert.equal(JSON.parse(out2).ret, 1);

  const out3 = execFileSync(process.execPath, ['-e', wrapped], {
    input: 'n = 2147483647, bad = 2147483647',
    encoding: 'utf8',
  }).trim();
  assert.equal(JSON.parse(out3).ret, 2147483647);
});

test('Python First Bad Version injects isBadVersion despite comment and passes 1 arg', () => {
  const userPy = `# The isBadVersion API is already defined for you.
# def isBadVersion(version):

class Solution(object):
    def firstBadVersion(self, n):
        l, r = 1, n
        while l <= r:
            m = l + (r - l) // 2
            if isBadVersion(m):
                r = m - 1
            else:
                l = m + 1
        return l`;

  const wrapped = wrapCodeWithHarness(userPy, FBV_SIG, 'python');
  assert.match(wrapped, /def isBadVersion\(version\):/);
  assert.match(wrapped, /sol\.firstBadVersion\(arg0\)/);
  assert.doesNotMatch(wrapped, /sol\.firstBadVersion\(arg0,\s*arg1\)/);

  try {
    const out1 = execFileSync('python', ['-c', wrapped], {
      input: 'n = 5, bad = 4',
      encoding: 'utf8',
    }).trim();
    assert.equal(JSON.parse(out1).ret, 4);
  } catch (err) {
    // Only skip runtime exec if python isn't installed on this host
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
  }
});

test('detectUnsupportedManualHarness skips registered adapters, normal problems, matching manual problems, and custom main()', () => {
  const fbvCpp = 'class Solution { public: int firstBadVersion(int n) { return 1; } };';
  assert.equal(detectUnsupportedManualHarness(fbvCpp, FBV_SIG, 'cpp17'), null);

  const normalSig = { name: 'twoSum', params: [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }], return: { type: 'integer[]' } };
  assert.equal(detectUnsupportedManualHarness('class Solution { public: vector<int> twoSum(vector<int>& n, int t) { return {}; } };', normalSig, 'cpp17'), null);

  const islandsSig = { name: 'numIslands', manual: true, params: [{ name: 'grid', type: 'character[][]' }], return: { type: 'integer' } };
  assert.equal(detectUnsupportedManualHarness('class Solution { public: int numIslands(vector<vector<char>>& grid) { return 0; } };', islandsSig, 'cpp17'), null);

  const guessSig = { name: 'guessNumber', manual: true, params: [{ name: 'n', type: 'integer' }, { name: 'pick', type: 'integer' }], return: { type: 'integer' } };
  assert.equal(detectUnsupportedManualHarness('int main() { return 0; }', guessSig, 'cpp17'), null);
});

test('detectUnsupportedManualHarness catches arity and node/primitive mismatches on unregistered manual problems', () => {
  const guessSig = { name: 'guessNumber', manual: true, params: [{ name: 'n', type: 'integer' }, { name: 'pick', type: 'integer' }], return: { type: 'integer' } };
  const guessRes = detectUnsupportedManualHarness(
    'class Solution { public: int guessNumber(int n) { return guess(n); } };',
    guessSig,
    'cpp17'
  );
  assert.ok(guessRes);
  assert.equal(guessRes.expectedParams, 2);
  assert.equal(guessRes.actualParams, 1);
  assert.match(guessRes.message, /Submit to LeetCode/);

  const cycleSig = { name: 'hasCycle', manual: true, params: [{ name: 'head', type: 'ListNode' }, { name: 'pos', type: 'integer' }], return: { type: 'boolean' } };
  const cycleRes = detectUnsupportedManualHarness(
    'class Solution { public: bool hasCycle(ListNode *head) { return false; } };',
    cycleSig,
    'cpp17'
  );
  assert.ok(cycleRes);
  assert.equal(cycleRes.expectedParams, 2);
  assert.equal(cycleRes.actualParams, 1);

  const lcaSig = { name: 'lowestCommonAncestor', manual: true, params: [{ name: 'root', type: 'TreeNode' }, { name: 'p', type: 'integer' }, { name: 'q', type: 'integer' }], return: { type: 'TreeNode' } };
  const lcaRes = detectUnsupportedManualHarness(
    'class Solution { public: TreeNode* lowestCommonAncestor(TreeNode* root, TreeNode* p, TreeNode* q) { return root; } };',
    lcaSig,
    'cpp17'
  );
  assert.ok(lcaRes);
  assert.match(lcaRes.detail, /expects treenode.*provides integer/i);

  const cloneSig = { name: 'cloneGraph', manual: true, params: [{ name: 'edges', type: 'integer[][]' }], return: { type: 'boolean' } };
  const cloneRes = detectUnsupportedManualHarness(
    'class Solution { public: Node* cloneGraph(Node* node) { return node; } };',
    cloneSig,
    'cpp17'
  );
  assert.ok(cloneRes);
  assert.match(cloneRes.detail, /expects node.*provides integer\[\]\[\]/i);
});

