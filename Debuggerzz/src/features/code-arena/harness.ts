/**
 * Dynamic Function Harness Generator for LeetCode problems in BCE Code Arena.
 * Appends or prepends driver code based on signature metadata and language.
 */

/**
 * Checks whether the student code contains a custom main() entry point.
 */
export function hasMainFunction(studentCode: string, language: string): boolean {
  if (!studentCode || typeof studentCode !== 'string') return false;
  const lang = (language || '').toLowerCase();

  if (lang.includes('cpp') || lang.includes('c') || lang.includes('gcc')) {
    return /\b(int|void)\s+main\s*\(/i.test(studentCode);
  }
  if (lang.includes('java')) {
    return /\bpublic\s+static\s+void\s+main\s*\(/i.test(studentCode);
  }
  if (lang.includes('python')) {
    return /if\s+__name__\s*==\s*['"]__main__['"]\s*:/i.test(studentCode) || /\bdef\s+main\s*\(/i.test(studentCode);
  }
  if (lang.includes('javascript') || lang.includes('js')) {
    return /\bfunction\s+main\s*\(/i.test(studentCode);
  }
  return false;
}

export function inferSignatureFromCode(code: string, language: string): any | null {
  if (!code || typeof code !== 'string') return null;
  const lang = (language || '').toLowerCase();

  function normalizeType(raw: string): string {
    let t = raw.replace(/^(?:public|private|protected)\s*:\s*/i, '');
    t = t.replace(/&|\*/g, '').trim().toLowerCase();
    if (/vector<vector<string>>|string\[\]\[\]/.test(t)) return 'vector<vector<string>>';
    if (/vector<vector<int>>|int\[\]\[\]/.test(t)) return 'integer[][]';
    if (/vector<pair<int,int>>|pair<int,int>\[\]/.test(t)) return 'pair<int,int>[]';
    if (/vector<array<int,2>>|array<int,2>\[\]/.test(t)) return 'array<int,2>[]';
    if (/vector<array<int,3>>|array<int,3>\[\]/.test(t)) return 'array<int,3>[]';
    if (/vector<array<int,4>>|array<int,4>\[\]/.test(t)) return 'array<int,4>[]';
    if (t === 'uint32_t' || t === 'unsigned int') return 'uint32_t';
    if (t === 'int' || t === 'int32_t') return 'integer';
    if (t === 'long' || t === 'long long' || t === 'int64_t') return 'long';
    if (t === 'float') return 'float';
    if (t === 'double') return 'double';
    if (t === 'bool' || t === 'boolean') return 'boolean';
    if (t === 'char' || t === 'character') return 'character';
    if (t === 'string' || t === 'str') return 'string';
    if (/vector<int>|int\[\]|list<int>/.test(t)) return 'integer[]';
    if (/vector<long>|long\[\]|vector<long long>/.test(t)) return 'long[]';
    if (/vector<string>|string\[\]/.test(t)) return 'string[]';
    if (/vector<char>|char\[\]/.test(t)) return 'character[]';
    if (/vector<bool>|bool\[\]/.test(t)) return 'boolean[]';
    if (t === 'listnode' || t === 'listnode*') return 'listnode';
    if (t === 'treenode' || t === 'treenode*') return 'treenode';
    return t || 'string';
  }

  // C++ / C
  if (lang.includes('cpp') || lang.includes('c') || lang.includes('gcc')) {
    const fnRegex = /(?:public\s*:\s*|private\s*:\s*|protected\s*:\s*)?(?:virtual\s+)?([\w<>,:\s*&]+?)\s+(\w+)\s*\(([^)]*)\)\s*(?:const)?\s*\{/g;
    let match;
    while ((match = fnRegex.exec(code)) !== null) {
      let rawRet = match[1].trim().replace(/^(?:public|private|protected)\s*:\s*/i, '').trim();
      const fnName = match[2].trim();
      const rawParams = match[3].trim();
      if (['if', 'while', 'for', 'switch', 'catch', 'main', 'class', 'struct'].includes(fnName)) continue;

      const params: any[] = [];
      if (rawParams) {
        const parts: string[] = [];
        let depth = 0;
        let cur = '';
        for (const ch of rawParams) {
          if (ch === '<') depth++;
          else if (ch === '>') depth = Math.max(0, depth - 1);
          if (ch === ',' && depth === 0) {
            if (cur.trim()) parts.push(cur.trim());
            cur = '';
          } else {
            cur += ch;
          }
        }
        if (cur.trim()) parts.push(cur.trim());
        for (const part of parts) {
          const cleanPart = part.replace(/\bconst\b/g, '').trim();
          const tokens = cleanPart.split(/\s+/);
          if (tokens.length >= 2) {
            const pName = tokens[tokens.length - 1].replace(/&|\*/g, '').trim();
            const pTypeRaw = tokens.slice(0, tokens.length - 1).join(' ').trim();
            params.push({ name: pName, type: normalizeType(pTypeRaw) });
          }
        }
      }

      return {
        name: fnName,
        params,
        return: { type: normalizeType(rawRet) },
      };
    }
  }

  // Python
  if (lang.includes('python') || lang.includes('py')) {
    const pyRegex = /def\s+([a-zA-Z_]\w*)\s*\(\s*self\s*(?:,\s*([^)]*))?\)\s*(?:->\s*([^:]+))?:/g;
    let match = pyRegex.exec(code);
    if (match) {
      const fnName = match[1].trim();
      const rawParams = match[2] ? match[2].trim() : '';
      const rawRet = match[3] ? match[3].trim() : 'void';
      const params: any[] = [];
      if (rawParams) {
        const parts = rawParams.split(',');
        for (const part of parts) {
          const segs = part.trim().split(':');
          const pName = segs[0].trim();
          const pType = segs[1] ? normalizeType(segs[1].trim()) : 'string';
          params.push({ name: pName, type: pType });
        }
      }
      return {
        name: fnName,
        params,
        return: { type: normalizeType(rawRet) },
      };
    }
  }

  // Java
  if (lang.includes('java')) {
    const javaRegex = /public\s+([\w<>,\[\]]+)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w,\s]+)?\s*\{/g;
    let match;
    while ((match = javaRegex.exec(code)) !== null) {
      const rawRet = match[1].trim();
      const fnName = match[2].trim();
      const rawParams = match[3].trim();
      if (['main', 'class', 'interface'].includes(fnName)) continue;

      const params: any[] = [];
      if (rawParams) {
        const parts = rawParams.split(',');
        for (const part of parts) {
          const tokens = part.trim().split(/\s+/);
          if (tokens.length >= 2) {
            const pName = tokens[tokens.length - 1].trim();
            const pTypeRaw = tokens.slice(0, tokens.length - 1).join(' ').trim();
            params.push({ name: pName, type: normalizeType(pTypeRaw) });
          }
        }
      }

      return {
        name: fnName,
        params,
        return: { type: normalizeType(rawRet) },
      };
    }
  }

  // JavaScript
  if (lang.includes('javascript') || lang.includes('js')) {
    const jsRegex = /(?:var|let|const)?\s*(\w+)\s*=\s*function\s*\(([^)]*)\)|function\s+(\w+)\s*\(([^)]*)\)/g;
    let match;
    while ((match = jsRegex.exec(code)) !== null) {
      const fnName = (match[1] || match[3] || '').trim();
      const rawParams = (match[2] || match[4] || '').trim();
      if (!fnName || ['main', 'solve', 'if', 'for'].includes(fnName)) continue;

      const params = rawParams ? rawParams.split(',').map(p => ({ name: p.trim(), type: 'string' })) : [];
      return {
        name: fnName,
        params,
        return: { type: 'string' },
      };
    }
  }

  return null;
}

export interface ManualHarnessAdapter {
  matches(signature: any): boolean;
  build(studentCode: string, params: any[], lang: string): string;
}

/**
 * Registry of custom/interactive LeetCode adapters where `signature.manual === true`
 * exposes extra judge inputs (e.g. `bad`, `pick`) or hidden APIs (e.g. `isBadVersion`).
 * Add future interactive adapters here without touching normal problem wrapping.
 */
const MANUAL_HARNESS_REGISTRY: Record<string, ManualHarnessAdapter> = {
  firstBadVersion: {
    matches: (sig) => Array.isArray(sig?.params) && sig.params.length >= 2,
    build: (studentCode, params, lang) => generateFirstBadVersionHarness(studentCode, params, lang),
  },
};

export interface UnsupportedManualHarnessInfo {
  functionName: string;
  expectedParams: number;
  actualParams: number | null;
  detail: string;
  message: string;
}

const NODE_POINTER_TYPES = new Set(['listnode', 'treenode', 'node', '_node']);
const SCALAR_SIG_TYPES = new Set(['integer', 'int', 'long', 'float', 'double', 'boolean', 'bool', 'character', 'char', 'string']);

function normalizeCheckType(raw: unknown): string {
  return String(raw || '').toLowerCase().replace(/\s+/g, '');
}

/**
 * Detects `signature.manual === true` LeetCode problems that have no registered adapter
 * and cannot be safely wrapped by the generic harness (arity mismatch or node/primitive mismatch).
 * Returns `null` for normal problems, registered adapters, or code with a custom `main()`.
 */
export function detectUnsupportedManualHarness(
  studentCode: string,
  signature: any,
  language: string
): UnsupportedManualHarnessInfo | null {
  if (!signature || typeof signature !== 'object' || signature.manual !== true) {
    return null;
  }
  if (hasMainFunction(studentCode, language)) {
    return null;
  }

  const funcName = typeof signature.name === 'string' ? signature.name : 'solution';
  const sigParams = Array.isArray(signature.params) ? signature.params : [];
  const adapter = MANUAL_HARNESS_REGISTRY[funcName];
  if (adapter && adapter.matches(signature)) {
    return null;
  }

  const inferred = inferSignatureFromCode(studentCode, language);
  if (!inferred) {
    if (typeof signature.typescriptCustomType === 'string' && signature.typescriptCustomType.trim().length > 0) {
      const detail = 'requires a judge-provided custom type or interactive API';
      return {
        functionName: funcName,
        expectedParams: sigParams.length,
        actualParams: null,
        detail,
        message: `This LeetCode problem (${funcName}) uses a custom/interactive judge driver that cannot be auto-wrapped (${detail}). Use "Submit to LeetCode" to verify on LeetCode, or add a custom main() to run locally.`,
      };
    }
    return null;
  }

  const actualCount = Array.isArray(inferred.params) ? inferred.params.length : 0;
  if (actualCount !== sigParams.length) {
    const detail = `stdin provides ${sigParams.length} parameter(s) while ${inferred.name}() accepts ${actualCount}`;
    return {
      functionName: funcName,
      expectedParams: sigParams.length,
      actualParams: actualCount,
      detail,
      message: `This LeetCode problem (${funcName}) uses a custom/interactive judge driver that cannot be auto-wrapped (${detail}). Use "Submit to LeetCode" to verify on LeetCode, or add a custom main() to run locally.`,
    };
  }

  for (let i = 0; i < sigParams.length; i++) {
    const sigParam = sigParams[i];
    const stuParam = inferred.params[i];
    const sigType = normalizeCheckType(sigParam?.type);
    const stuType = normalizeCheckType(stuParam?.type);

    const isNodeVsIncompatible =
      NODE_POINTER_TYPES.has(stuType) &&
      (SCALAR_SIG_TYPES.has(sigType) || sigType.includes('[]'));
    const isCustomNodeVsListNode =
      (stuType === 'node' || stuType === '_node') && sigType === 'listnode';

    if (isNodeVsIncompatible || isCustomNodeVsListNode) {
      const pName = sigParam?.name || `arg${i}`;
      const detail = `parameter "${pName}" expects ${stuParam.type} in ${inferred.name}() but judge stdin provides ${sigParam.type}`;
      return {
        functionName: funcName,
        expectedParams: sigParams.length,
        actualParams: actualCount,
        detail,
        message: `This LeetCode problem (${funcName}) uses a custom/interactive judge driver that cannot be auto-wrapped (${detail}). Use "Submit to LeetCode" to verify on LeetCode, or add a custom main() to run locally.`,
      };
    }
  }

  return null;
}

export function wrapCodeWithHarness(studentCode: string, signature: any, language: string): string {
  // If student provided a complete program containing main(), do not wrap
  if (hasMainFunction(studentCode, language)) {
    return studentCode;
  }

  let effectiveSig = signature;
  if (!effectiveSig || typeof effectiveSig !== 'object') {
    effectiveSig = inferSignatureFromCode(studentCode, language);
  }
  if (!effectiveSig || typeof effectiveSig !== 'object') {
    return studentCode; // Safety fallback
  }

  const funcName = effectiveSig.name;
  const params = effectiveSig.params || [];
  const retType = effectiveSig.return?.type || 'void';

  const lang = (language || '').toLowerCase().trim();
  const manualAdapter = MANUAL_HARNESS_REGISTRY[funcName];
  if (manualAdapter && manualAdapter.matches(effectiveSig)) {
    return manualAdapter.build(studentCode, params, lang);
  }
  if (lang.includes('cpp') || lang.includes('c++') || lang === 'c') {
    return generateCppHarness(studentCode, funcName, params, retType);
  }
  if (lang.includes('python') || lang.includes('py')) {
    return generatePythonHarness(studentCode, funcName, params, retType);
  }
  if (lang.includes('javascript') || lang.includes('js') || lang.includes('node')) {
    return generateJsHarness(studentCode, funcName, params, retType);
  }
  if (lang.includes('java')) {
    return generateJavaHarness(studentCode, funcName, params, retType);
  }
  return generateCppHarness(studentCode, funcName, params, retType);
}

/**
 * Computes the exact count of generated wrapper lines immediately preceding studentCode.
 * Returns 0 when unwrapped OR when a `#line 1 "solution.*"` directive already maps
 * compiler diagnostics directly to 1-based user editor line numbers.
 */
export function computeUserCodeLineOffset(wrappedCode: string, studentCode: string): number {
  if (!wrappedCode || !studentCode || wrappedCode === studentCode) {
    return 0;
  }

  const normWrapped = wrappedCode.replace(/\r\n/g, '\n');
  const normStudent = studentCode.replace(/\r\n/g, '\n');

  const lineDirectiveIdx = normWrapped.indexOf('#line 1 "solution.');
  if (lineDirectiveIdx !== -1) {
    const directiveEnd = normWrapped.indexOf('\n', lineDirectiveIdx);
    if (directiveEnd !== -1 && normWrapped.slice(directiveEnd + 1).startsWith(normStudent)) {
      return 0;
    }
  }

  const candidates = [normStudent];
  const javaCleaned = normStudent.replace(/\bpublic\s+class\s+Solution\b/g, 'class Solution');
  if (javaCleaned !== normStudent) {
    candidates.push(javaCleaned);
  }

  for (const candidate of candidates) {
    if (normWrapped.startsWith(candidate)) {
      return 0;
    }
    let idx = normWrapped.indexOf(`\n${candidate}\n`);
    if (idx === -1) {
      idx = normWrapped.indexOf(`\n${candidate}`);
    }
    if (idx !== -1) {
      let lineCount = 0;
      for (let i = 0; i <= idx; i++) {
        if (normWrapped.charCodeAt(i) === 10) lineCount++;
      }
      return lineCount;
    }
  }

  return 0;
}

function stripCommentsForApiCheck(code: string, isPython: boolean): string {
  if (isPython) {
    return code.replace(/#.*$/gm, '');
  }
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

/**
 * Interactive harness for LeetCode #278 (First Bad Version).
 * `signature.manual` exposes `(n, bad)` from stdin, while student code implements
 * `firstBadVersion(n)` and calls the judge-provided `isBadVersion(version)` API.
 */
function generateFirstBadVersionHarness(studentCode: string, params: any[], lang: string): string {
  const p0 = params[0]?.name || 'n';
  const p1 = params[1]?.name || 'bad';
  const isPython = lang.includes('python') || lang.includes('py');
  const codeWithoutComments = stripCommentsForApiCheck(studentCode, isPython);
  const definesApi = isPython
    ? /\bdef\s+isBadVersion\s*\(/.test(codeWithoutComments)
    : /\b(?:bool|boolean)\s+isBadVersion\s*\(|\bfunction\s+isBadVersion\s*\(|\bisBadVersion\s*=\s*(?:function\b|\()/.test(codeWithoutComments);

  if (lang === 'c' || lang === 'gcc') {
    const apiShim = definesApi
      ? ''
      : `static long long __debuggerzz_bad_version = 0;
static bool isBadVersion(int version) {
    return (long long)version >= __debuggerzz_bad_version;
}
`;
    return `#include <stdio.h>
#include <stdlib.h>
#include <stdbool.h>
#include <ctype.h>

${apiShim}#line 1 "solution.c"
${studentCode}
#line 10000 "harness.c"

static int __dbz_read_next_int(int *out) {
    int c;
    while ((c = getchar()) != EOF) {
        if (c == '-' || isdigit(c)) {
            ungetc(c, stdin);
            return scanf("%d", out) == 1;
        }
    }
    return 0;
}

int main(void) {
    int arg0 = 0, arg1 = 0;
    while (__dbz_read_next_int(&arg0) && __dbz_read_next_int(&arg1)) {
        ${definesApi ? '' : '__debuggerzz_bad_version = (long long)arg1;'}
        int res = firstBadVersion(arg0);
        printf("{\\"ret\\":%d,\\"params\\":{\\"${p0}\\":%d,\\"param0\\":%d,\\"arg0\\":%d,\\"${p1}\\":%d,\\"param1\\":%d,\\"arg1\\":%d}}\\n",
               res, arg0, arg0, arg0, arg1, arg1, arg1);
    }
    return 0;
}
`;
  }

  if (lang.includes('python') || lang.includes('py')) {
    const apiShim = definesApi
      ? ''
      : `_debuggerzz_bad_version = 0

def isBadVersion(version):
    return version >= _debuggerzz_bad_version
`;
    return `import re
import sys
import json

${apiShim}
${studentCode}

def run_harness():
    ${definesApi ? '' : 'global _debuggerzz_bad_version\n    '}nums = [int(x) for x in re.findall(r'-?\\d+', sys.stdin.read())]
    if len(nums) < 2:
        return
    sol = Solution()
    idx = 0
    while idx + 1 < len(nums):
        arg0 = nums[idx]
        arg1 = nums[idx + 1]
        idx += 2
        ${definesApi ? '' : '_debuggerzz_bad_version = arg1'}
        res = sol.firstBadVersion(arg0)
        print(json.dumps({
            "ret": res,
            "params": {
                "${p0}": arg0, "arg0": arg0, "param0": arg0,
                "${p1}": arg1, "arg1": arg1, "param1": arg1
            }
        }))

if __name__ == '__main__':
    run_harness()
`;
  }

  if (lang.includes('javascript') || lang.includes('js') || lang.includes('node')) {
    const apiShim = definesApi
      ? ''
      : `let __debuggerzzBadVersion = 0;
function isBadVersion(version) {
    return version >= __debuggerzzBadVersion;
}
`;
    return `const fs = require('fs');

${apiShim}
${studentCode}

function runHarness() {
    const raw = fs.readFileSync(0, 'utf-8');
    const matches = raw.match(/-?\\d+/g) || [];
    if (matches.length < 2) return;
    const fn = typeof solution === 'function'
        ? solution(isBadVersion)
        : (typeof Solution === 'function' ? (n) => new Solution().firstBadVersion(n) : null);
    if (!fn) {
        console.error('Could not locate solution(isBadVersion) or Solution.firstBadVersion');
        process.exit(1);
    }
    for (let i = 0; i + 1 < matches.length; i += 2) {
        const arg0 = parseInt(matches[i], 10);
        const arg1 = parseInt(matches[i + 1], 10);
        ${definesApi ? '' : '__debuggerzzBadVersion = arg1;'}
        const res = fn(arg0);
        console.log(JSON.stringify({
            ret: res,
            params: {
                "${p0}": arg0, arg0, param0: arg0,
                "${p1}": arg1, arg1, param1: arg1
            }
        }));
    }
}

runHarness();
`;
  }

  if (lang.includes('java')) {
    const cleanedCode = studentCode.replace(/\bpublic\s+class\s+Solution\b/g, 'class Solution');
    const hasVersionControl = /\bclass\s+VersionControl\b/.test(codeWithoutComments);
    const vcShim = hasVersionControl
      ? ''
      : `class VersionControl {
    static long __debuggerzzBadVersion = 0;
    boolean isBadVersion(int version) {
        return (long) version >= __debuggerzzBadVersion;
    }
}
`;
    return `import java.io.*;
import java.util.*;
import java.util.regex.*;

${vcShim}
${cleanedCode}

public class Main {
    public static void main(String[] args) throws Exception {
        StringBuilder sb = new StringBuilder();
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        String line;
        while ((line = br.readLine()) != null) {
            sb.append(line).append('\\n');
        }
        Matcher m = Pattern.compile("-?\\\\d+").matcher(sb.toString());
        List<Integer> nums = new ArrayList<>();
        while (m.find()) {
            nums.add(Integer.parseInt(m.group()));
        }
        Solution sol = new Solution();
        for (int i = 0; i + 1 < nums.size(); i += 2) {
            int arg0 = nums.get(i);
            int arg1 = nums.get(i + 1);
            ${hasVersionControl ? '' : 'VersionControl.__debuggerzzBadVersion = (long) arg1;'}
            int res = sol.firstBadVersion(arg0);
            System.out.println(res);
        }
    }
}
`;
  }

  // Default: C++ (cpp17 / cpp / c++)
  const apiShim = definesApi
    ? ''
    : `static long long __debuggerzz_bad_version = 0;
static bool isBadVersion(int version) {
    return static_cast<long long>(version) >= __debuggerzz_bad_version;
}
`;
  return `#include <iostream>
#include <cctype>
#include <cstdint>
#include <climits>
#include <algorithm>
#include <vector>
#include <string>
using namespace std;

${apiShim}
#line 1 "solution.cpp"
${studentCode}
#line 10000 "harness.cpp"

static bool __dbz_read_next_int(int& out) {
    char c;
    while (cin.get(c)) {
        if (c == '-' || isdigit(static_cast<unsigned char>(c))) {
            cin.putback(c);
            return static_cast<bool>(cin >> out);
        }
    }
    return false;
}

int main() {
    Solution sol;
    int arg0 = 0, arg1 = 0;
    while (__dbz_read_next_int(arg0) && __dbz_read_next_int(arg1)) {
        ${definesApi ? '' : '__debuggerzz_bad_version = static_cast<long long>(arg1);'}
        auto res = sol.firstBadVersion(arg0);
        cout << "{\\"ret\\":" << res << ",\\"params\\":{\\"${p0}\\":" << arg0 << ",\\"param0\\":" << arg0 << ",\\"arg0\\":" << arg0 << ",\\"${p1}\\":" << arg1 << ",\\"param1\\":" << arg1 << ",\\"arg1\\":" << arg1 << "}}" << endl;
    }
    return 0;
}
`;
}

function getCppParseFunc(type: string): string {
  const norm = type.toLowerCase().replace(/\s+/g, '');
  if (norm === 'integer' || norm === 'int' || norm === 'int32_t') return 'HarnessParser::parseInteger(cin)';
  if (norm === 'uint32_t' || norm === 'unsignedint' || norm === 'unsigned') return 'HarnessParser::parseUnsignedInt(cin)';
  if (norm === 'long' || norm === 'longlong' || norm === 'int64_t' || norm === 'long long') return 'HarnessParser::parseLong(cin)';
  if (norm === 'float') return 'HarnessParser::parseFloat(cin)';
  if (norm === 'double') return 'HarnessParser::parseDouble(cin)';
  if (norm === 'string') return 'HarnessParser::parseString(cin)';
  if (norm === 'character' || norm === 'char') return 'HarnessParser::parseChar(cin)';
  if (norm === 'boolean' || norm === 'bool') return 'HarnessParser::parseBool(cin)';

  if (norm === 'integer[]' || norm === 'int[]' || norm === 'vector<int>' || norm === 'list<integer>') return 'HarnessParser::parseIntegerArray(cin)';
  if (norm === 'long[]' || norm === 'longlong[]' || norm === 'vector<longlong>' || norm === 'vector<long>' || norm === 'vector<long long>' || norm === 'list<long>') return 'HarnessParser::parseLongArray(cin)';
  if (norm === 'float[]' || norm === 'vector<float>' || norm === 'list<float>') return 'HarnessParser::parseFloatArray(cin)';
  if (norm === 'double[]' || norm === 'vector<double>' || norm === 'list<double>') return 'HarnessParser::parseDoubleArray(cin)';
  if (norm === 'string[]' || norm === 'vector<string>' || norm === 'list<string>') return 'HarnessParser::parseStringArray(cin)';
  if (norm === 'character[]' || norm === 'char[]' || norm === 'vector<char>' || norm === 'list<character>') return 'HarnessParser::parseCharArray(cin)';
  if (norm === 'boolean[]' || norm === 'bool[]' || norm === 'vector<bool>' || norm === 'list<boolean>') return 'HarnessParser::parseBoolArray(cin)';

  if (norm === 'integer[][]' || norm === 'int[][]' || norm === 'vector<vector<int>>' || norm === 'list<list<integer>>') return 'HarnessParser::parseIntegerMatrix(cin)';
  if (norm === 'pair<int,int>[]' || norm === 'vector<pair<int,int>>') return 'HarnessParser::parseIntPairArray(cin)';
  const fixedArrMatch = norm.match(/^(?:vector<)?array<int,(\d+)>(?:>|\[\])$/);
  if (fixedArrMatch) return `HarnessParser::parseFixedIntArrayList<${fixedArrMatch[1]}>(cin)`;
  if (norm === 'long[][]' || norm === 'vector<vector<longlong>>' || norm === 'vector<vector<long>>' || norm === 'vector<vector<long long>>') return 'HarnessParser::parseLongMatrix(cin)';
  if (norm === 'float[][]' || norm === 'vector<vector<float>>') return 'HarnessParser::parseFloatMatrix(cin)';
  if (norm === 'double[][]' || norm === 'vector<vector<double>>') return 'HarnessParser::parseDoubleMatrix(cin)';
  if (norm === 'string[][]' || norm === 'vector<vector<string>>') return 'HarnessParser::parseStringMatrix(cin)';
  if (norm === 'character[][]' || norm === 'char[][]' || norm === 'vector<vector<char>>') return 'HarnessParser::parseCharMatrix(cin)';
  if (norm === 'boolean[][]' || norm === 'bool[][]' || norm === 'vector<vector<bool>>') return 'HarnessParser::parseBoolMatrix(cin)';

  if (norm === 'listnode') return 'HarnessParser::parseListNode(cin)';
  if (norm === 'treenode') return 'HarnessParser::parseTreeNode(cin)';

  return 'HarnessParser::parseString(cin)'; // fallback
}

function generateCppHarness(studentCode: string, funcName: string, params: any[], retType: string): string {
  const parseLines = params.map((p, idx) => {
    return `        auto arg${idx} = ${getCppParseFunc(p.type)};`;
  });
  const argsList = params.map((_, idx) => `arg${idx}`).join(', ');

  const parserLibrary = `
#include <iostream>
#include <vector>
#include <string>
#include <sstream>
#include <algorithm>
#include <queue>
#include <deque>
#include <array>
#include <utility>
#include <cctype>
#include <unordered_map>
#include <unordered_set>
#include <map>
#include <set>
#include <stack>
#include <cmath>
#include <climits>
#include <numeric>
#include <iomanip>
#include <cstdint>
#include <random>
#include <functional>
#include <iterator>
#include <cstring>

using namespace std;

// Definitions
#ifndef LEETCODE_STRUCTS
#define LEETCODE_STRUCTS
struct ListNode {
    int val;
    ListNode *next;
    ListNode() : val(0), next(nullptr) {}
    ListNode(int x) : val(x), next(nullptr) {}
    ListNode(int x, ListNode *next) : val(x), next(next) {}
};

struct TreeNode {
    int val;
    TreeNode *left;
    TreeNode *right;
    TreeNode() : val(0), left(nullptr), right(nullptr) {}
    TreeNode(int x) : val(x), left(nullptr), right(nullptr) {}
    TreeNode(int x, TreeNode *left, TreeNode *right) : val(x), left(left), right(right) {}
};
#endif

namespace HarnessParser {
    void skipParamLabel(istream& in) {
        while (in) {
            char c;
            if (!(in >> c)) break;
            if (c == ',' || isspace(c)) continue;
            if (isalpha(c) || c == '_') {
                string token;
                token.push_back(c);
                while (in.get(c)) {
                    if (isalnum(c) || c == '_') {
                        token.push_back(c);
                    } else {
                        in.putback(c);
                        break;
                    }
                }
                while (in.get(c) && isspace(c));
                if (c == '=') {
                    continue;
                } else {
                    in.putback(c);
                    for (int i = (int)token.size() - 1; i >= 0; --i) {
                        in.putback(token[i]);
                    }
                    break;
                }
            } else {
                in.putback(c);
                break;
            }
        }
    }

    void skipWhitespaceAndChar(istream& in, char expected) {
        skipParamLabel(in);
        char c;
        while (in >> c) {
            if (c == expected) return;
        }
    }

    char peekNextChar(istream& in) {
        skipParamLabel(in);
        char c;
        if (in >> c) {
            in.putback(c);
            return c;
        }
        return '\\0';
    }

    int parseInteger(istream& in) {
        skipParamLabel(in);
        int x = 0;
        in >> x;
        return x;
    }

    uint32_t parseUnsignedInt(istream& in) {
        skipParamLabel(in);
        uint32_t x = 0;
        in >> x;
        return x;
    }

    long long parseLong(istream& in) {
        skipParamLabel(in);
        long long x = 0;
        in >> x;
        return x;
    }

    float parseFloat(istream& in) {
        skipParamLabel(in);
        float x = 0.0f;
        in >> x;
        return x;
    }

    double parseDouble(istream& in) {
        skipParamLabel(in);
        double x = 0.0;
        in >> x;
        return x;
    }

    bool parseBool(istream& in) {
        skipParamLabel(in);
        char c = peekNextChar(in);
        if (c == 't' || c == 'T' || c == 'f' || c == 'F') {
            string s;
            in >> s;
            transform(s.begin(), s.end(), s.begin(), ::tolower);
            return s.find("true") != string::npos;
        }
        int x = 0;
        in >> x;
        return x != 0;
    }

    char parseChar(istream& in) {
        skipParamLabel(in);
        char c;
        while (in >> c) {
            if (c == '\\'') {
                char ch;
                in.get(ch);
                char endQuote;
                in >> endQuote;
                return ch;
            } else if (c == '"') {
                char ch;
                in.get(ch);
                char endQuote;
                in >> endQuote;
                return ch;
            } else {
                return c;
            }
        }
        return '\\0';
    }

    string parseString(istream& in) {
        skipParamLabel(in);
        string s;
        char c;
        while (in.get(c) && isspace(c));
        if (c == '"' || c == '\\'') {
            char quote = c;
            while (in.get(c)) {
                if (c == '\\\\') {
                    char next;
                    if (in.get(next)) {
                        if (next == 'n') s.push_back('\\n');
                        else if (next == 't') s.push_back('\\t');
                        else s.push_back(next);
                    }
                } else if (c == quote) {
                    break;
                } else {
                    s.push_back(c);
                }
            }
        } else {
            s.push_back(c);
            while (in.get(c) && !isspace(c) && c != ',') {
                s.push_back(c);
            }
            if (c == ',') in.putback(c);
        }
        return s;
    }

    vector<int> parseIntegerArray(istream& in) {
        skipParamLabel(in);
        vector<int> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            skipParamLabel(in);
            int x;
            in >> x;
            res.push_back(x);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<long long> parseLongArray(istream& in) {
        skipParamLabel(in);
        vector<long long> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            skipParamLabel(in);
            long long x;
            in >> x;
            res.push_back(x);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<float> parseFloatArray(istream& in) {
        skipParamLabel(in);
        vector<float> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            skipParamLabel(in);
            float x;
            in >> x;
            res.push_back(x);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<double> parseDoubleArray(istream& in) {
        skipParamLabel(in);
        vector<double> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            skipParamLabel(in);
            double x;
            in >> x;
            res.push_back(x);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<string> parseStringArray(istream& in) {
        skipParamLabel(in);
        vector<string> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            string s = parseString(in);
            res.push_back(s);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<char> parseCharArray(istream& in) {
        vector<string> arr = parseStringArray(in);
        vector<char> res;
        for (const string& s : arr) {
            res.push_back(s.empty() ? '\\0' : s[0]);
        }
        return res;
    }

    vector<bool> parseBoolArray(istream& in) {
        skipParamLabel(in);
        vector<bool> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            bool b = parseBool(in);
            res.push_back(b);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<int>> parseIntegerMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<int>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<int> row = parseIntegerArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<long long>> parseLongMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<long long>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<long long> row = parseLongArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<float>> parseFloatMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<float>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<float> row = parseFloatArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<double>> parseDoubleMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<double>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<double> row = parseDoubleArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<string>> parseStringMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<string>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<string> row = parseStringArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<char>> parseCharMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<char>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<char> row = parseCharArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    vector<vector<bool>> parseBoolMatrix(istream& in) {
        skipParamLabel(in);
        vector<vector<bool>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            vector<bool> row = parseBoolArray(in);
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    int parseNextIntToken(istream& in) {
        skipParamLabel(in);
        int x = 0;
        in >> x;
        return x;
    }

    vector<pair<int, int>> parseIntPairArray(istream& in) {
        skipParamLabel(in);
        vector<pair<int, int>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            char openCh = peekNextChar(in);
            if (openCh == '(' || openCh == '[') in >> openCh;
            int a = parseNextIntToken(in);
            char comma = 0;
            in >> comma;
            int b = parseNextIntToken(in);
            char closeCh = peekNextChar(in);
            if (closeCh == ')' || closeCh == ']') in >> closeCh;
            res.push_back({a, b});
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    template <size_t N>
    vector<array<int, N>> parseFixedIntArrayList(istream& in) {
        skipParamLabel(in);
        vector<array<int, N>> res;
        skipWhitespaceAndChar(in, '[');
        if (peekNextChar(in) == ']') {
            skipWhitespaceAndChar(in, ']');
            return res;
        }
        while (in) {
            char openCh = peekNextChar(in);
            if (openCh == '(' || openCh == '[') in >> openCh;
            array<int, N> row{};
            for (size_t i = 0; i < N; ++i) {
                row[i] = parseNextIntToken(in);
                if (i + 1 < N) {
                    char comma = 0;
                    in >> comma;
                }
            }
            char closeCh = peekNextChar(in);
            if (closeCh == ')' || closeCh == ']') in >> closeCh;
            res.push_back(row);
            char sep;
            if (!(in >> sep)) break;
            if (sep == ']') break;
        }
        return res;
    }

    ListNode* parseListNode(istream& in) {
        vector<int> arr = parseIntegerArray(in);
        if (arr.empty()) return nullptr;
        ListNode* head = new ListNode(arr[0]);
        ListNode* curr = head;
        for (size_t i = 1; i < arr.size(); ++i) {
            curr->next = new ListNode(arr[i]);
            curr = curr->next;
        }
        return head;
    }

    TreeNode* parseTreeNode(istream& in) {
        skipWhitespaceAndChar(in, '[');
        char next = peekNextChar(in);
        if (next == ']') {
            skipWhitespaceAndChar(in, ']');
            return nullptr;
        }
        vector<string> tokens;
        while (true) {
            string tok;
            char c;
            while (in.get(c) && isspace(c));
            if (c == ']' || c == ',') {
                in.putback(c);
            } else {
                tok.push_back(c);
                while (in.get(c)) {
                    if (c == ',' || c == ']') {
                        in.putback(c);
                        break;
                    }
                    if (!isspace(c)) tok.push_back(c);
                }
            }
            tokens.push_back(tok);
            char sep;
            in >> sep;
            if (sep == ']') break;
        }
        
        if (tokens.empty() || tokens[0] == "null" || tokens[0] == "None" || tokens[0].empty()) return nullptr;
        
        TreeNode* root = new TreeNode(stoi(tokens[0]));
        queue<TreeNode*> q;
        q.push(root);
        size_t i = 1;
        while (!q.empty() && i < tokens.size()) {
            TreeNode* curr = q.front();
            q.pop();
            if (curr) {
                if (i < tokens.size() && tokens[i] != "null" && tokens[i] != "None" && !tokens[i].empty()) {
                    curr->left = new TreeNode(stoi(tokens[i]));
                    q.push(curr->left);
                }
                i++;
                if (i < tokens.size() && tokens[i] != "null" && tokens[i] != "None" && !tokens[i].empty()) {
                    curr->right = new TreeNode(stoi(tokens[i]));
                    q.push(curr->right);
                }
                i++;
            }
        }
        return root;
    }

    void printValue(int x) { cout << x << endl; }
    void printValue(long long x) { cout << x << endl; }
    void printValue(float x) { cout << x << endl; }
    void printValue(double x) { cout << x << endl; }
    void printValue(bool x) { cout << (x ? "true" : "false") << endl; }
    void printValue(char c) { cout << char(39) << c << char(39) << endl; }
    void printValue(const string& s) { cout << '"' << s << '"' << endl; }
    
    template<typename T>
    void printValue(const vector<T>& v) {
        cout << "[";
        for (size_t i = 0; i < v.size(); ++i) {
            cout << v[i] << (i + 1 < v.size() ? "," : "");
        }
        cout << "]" << endl;
    }

    template<typename T>
    void printValue(const vector<vector<T>>& m) {
        cout << "[";
        for (size_t i = 0; i < m.size(); ++i) {
            cout << "[";
            for (size_t j = 0; j < m[i].size(); ++j) {
                cout << m[i][j] << (j + 1 < m[i].size() ? "," : "");
            }
            cout << "]" << (i + 1 < m.size() ? "," : "");
        }
        cout << "]" << endl;
    }

    void printValue(ListNode* head) {
        cout << "[";
        ListNode* curr = head;
        while (curr) {
            cout << curr->val << (curr->next ? "," : "");
            curr = curr->next;
        }
        cout << "]" << endl;
    }

    void printValue(TreeNode* root) {
        if (!root) {
            cout << "[]" << endl;
            return;
        }
        vector<string> res;
        queue<TreeNode*> q;
        q.push(root);
        while (!q.empty()) {
            TreeNode* curr = q.front();
            q.pop();
            if (curr) {
                res.push_back(to_string(curr->val));
                q.push(curr->left);
                q.push(curr->right);
            } else {
                res.push_back("null");
            }
        }
        while (!res.empty() && res.back() == "null") {
            res.pop_back();
        }
        cout << "[";
        for (size_t i = 0; i < res.size(); ++i) {
            cout << res[i] << (i + 1 < res.size() ? "," : "");
        }
        cout << "]" << endl;
    }

    string serializeValue(int x) { return to_string(x); }
    string serializeValue(unsigned int x) { return to_string(x); }
    string serializeValue(long long x) { return to_string(x); }
    string serializeValue(float x) { return to_string(x); }
    string serializeValue(double x) { return to_string(x); }
    string serializeValue(bool x) { return x ? "true" : "false"; }
    string serializeValue(char c) { return string(1, '"') + c + string(1, '"'); }
    string serializeValue(const string& s) { return string(1, '"') + s + string(1, '"'); }

    string serializeValue(const pair<int, int>& p) {
        return "[" + to_string(p.first) + "," + to_string(p.second) + "]";
    }

    template<size_t N>
    string serializeValue(const array<int, N>& arr) {
        string s = "[";
        for (size_t i = 0; i < N; ++i) {
            s += to_string(arr[i]) + (i + 1 < N ? "," : "");
        }
        s += "]";
        return s;
    }
    
    template<typename T>
    string serializeValue(const vector<T>& v) {
        string s = "[";
        for (size_t i = 0; i < v.size(); ++i) {
            s += serializeValue(v[i]) + (i + 1 < v.size() ? "," : "");
        }
        s += "]";
        return s;
    }

    template<typename T>
    string serializeValue(const vector<vector<T>>& m) {
        string s = "[";
        for (size_t i = 0; i < m.size(); ++i) {
            s += serializeValue(m[i]) + (i + 1 < m.size() ? "," : "");
        }
        s += "]";
        return s;
    }

    string serializeValue(ListNode* head) {
        string s = "[";
        ListNode* curr = head;
        while (curr) {
            s += to_string(curr->val) + (curr->next ? "," : "");
            curr = curr->next;
        }
        s += "]";
        return s;
    }

    string serializeValue(TreeNode* root) {
        if (!root) return "[]";
        vector<string> res;
        queue<TreeNode*> q;
        q.push(root);
        while (!q.empty()) {
            TreeNode* curr = q.front();
            q.pop();
            if (curr) {
                res.push_back(to_string(curr->val));
                q.push(curr->left);
                q.push(curr->right);
            } else {
                res.push_back("null");
            }
        }
        while (!res.empty() && res.back() == "null") res.pop_back();
        string s = "[";
        for (size_t i = 0; i < res.size(); ++i) {
            s += res[i] + (i + 1 < res.size() ? "," : "");
        }
        s += "]";
        return s;
    }
}
`;

  return `${parserLibrary}
#line 1 "solution.cpp"
${studentCode}
#line 10000 "harness.cpp"

int main() {
    Solution sol;
    while (HarnessParser::peekNextChar(cin) != '\\0') {
${parseLines.join('\n')}
        ${retType !== 'void' ? `auto res = sol.${funcName}(${argsList}); string retStr = HarnessParser::serializeValue(res);` : `sol.${funcName}(${argsList}); string retStr = "null";`}
        cout << "{\\"ret\\":" << retStr << ",\\"params\\":{";
        ${params.map((p, idx) => `cout << "\\"${p.name}\\":" << HarnessParser::serializeValue(arg${idx}) << ",\\"param${idx}\\":" << HarnessParser::serializeValue(arg${idx}) << ",\\"arg${idx}\\":" << HarnessParser::serializeValue(arg${idx})${idx + 1 < params.length ? ' << ","' : ''};`).join('\n        ')}
        cout << "}}" << endl;
    }
    return 0;
}
`;
}

function generatePythonHarness(studentCode: string, funcName: string, params: any[], retType: string): string {
  const parseLines = params.map((p, idx) => {
    const norm = p.type.toLowerCase().replace(/\s+/g, '');
    let parseExpr = `parse_input_val(lines[idx], "${norm}")`;
    if (norm === 'listnode') parseExpr = `listToLinkedList(${parseExpr})`;
    if (norm === 'treenode') parseExpr = `listToTree(${parseExpr})`;
    return `            arg${idx} = ${parseExpr}
            idx += 1`;
  });
  const argsList = params.map((_, idx) => `arg${idx}`).join(', ');

  const pythonLibrary = `
import sys
import json

class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

def listToLinkedList(arr):
    if not arr: return None
    head = ListNode(arr[0])
    curr = head
    for x in arr[1:]:
        curr.next = ListNode(x)
        curr = curr.next
    return head

def linkedListToList(head):
    arr = []
    curr = head
    while curr:
        arr.append(curr.val)
        curr = curr.next
    return arr

def listToTree(arr):
    if not arr: return None
    root = TreeNode(arr[0])
    queue = [root]
    i = 1
    while queue and i < len(arr):
        curr = queue.pop(0)
        if curr:
            if i < len(arr) and arr[i] is not None:
                curr.left = TreeNode(arr[i])
                queue.append(curr.left)
            i += 1
            if i < len(arr) and arr[i] is not None:
                curr.right = TreeNode(arr[i])
                queue.append(curr.right)
            i += 1
    return root

def treeToList(root):
    if not root: return []
    res = []
    queue = [root]
    while queue:
        curr = queue.pop(0)
        if curr:
            res.append(curr.val)
            queue.append(curr.left)
            queue.append(curr.right)
        else:
            res.append(None)
    while res and res[-1] is None:
        res.pop()
    return res

def parse_input_val(line, expected_type):
    line = line.strip()
    if not line: return None
    if '=' in line:
        line = line.split('=', 1)[1].strip()
    try:
        return json.loads(line)
    except:
        return line

def serialize_val(v):
    if v is None: return None
    if isinstance(v, bool): return v
    if isinstance(v, (int, float, str, list, dict)): return v
    if isinstance(v, ListNode): return linkedListToList(v)
    if isinstance(v, TreeNode): return treeToList(v)
    return str(v)
`;

  return `${pythonLibrary}
${studentCode}

def run_harness():
    lines = [line.strip() for line in sys.stdin if line.strip()]
    if not lines:
        return
    
    idx = 0
    sol = Solution()
    while idx < len(lines):
        try:
${parseLines.join('\n')}
            ${retType !== 'void' ? `res = sol.${funcName}(${argsList})` : `sol.${funcName}(${argsList})\n            res = None`}
            params_dict = {}
${params.map((p, idx) => `            params_dict["${p.name}"] = serialize_val(arg${idx})
            params_dict["arg${idx}"] = serialize_val(arg${idx})
            params_dict["param${idx}"] = serialize_val(arg${idx})`).join('\n')}
            output_obj = {
                "ret": serialize_val(res),
                "params": params_dict
            }
            print(json.dumps(output_obj))
        except Exception as e:
            sys.stderr.write(f"Runtime Exception: {str(e)}\\n")
            sys.exit(1)

if __name__ == '__main__':
    run_harness()
`;
}

function generateJsHarness(studentCode: string, funcName: string, params: any[], retType: string): string {
  const parseLines = params.map((p, idx) => {
    const norm = p.type.toLowerCase().replace(/\s+/g, '');
    let parseExpr = `parseInputVal(lines[idx++])`;
    if (norm === 'listnode') parseExpr = `listToLinkedList(${parseExpr})`;
    if (norm === 'treenode') parseExpr = `listToTree(${parseExpr})`;
    return `            let arg${idx} = ${parseExpr};`;
  });
  const argsList = params.map((_, idx) => `arg${idx}`).join(', ');

  const jsLibrary = `
const fs = require('fs');

function ListNode(val, next) {
    this.val = (val===undefined ? 0 : val)
    this.next = (next===undefined ? null : next)
}

function TreeNode(val, left, right) {
    this.val = (val===undefined ? 0 : val)
    this.left = (left===undefined ? null : left)
    this.right = (right===undefined ? null : right)
}

function parseInputVal(raw) {
    if (!raw) return null;
    let line = raw.trim();
    if (line.includes('=')) {
        line = line.split('=')[1].trim();
    }
    try {
        return JSON.parse(line);
    } catch {
        return line;
    }
}

function listToLinkedList(arr) {
    if (!arr || !arr.length) return null;
    let head = new ListNode(arr[0]);
    let curr = head;
    for (let i = 1; i < arr.length; i++) {
        curr.next = new ListNode(arr[i]);
        curr = curr.next;
    }
    return head;
}

function linkedListToList(head) {
    const arr = [];
    let curr = head;
    while (curr) {
        arr.push(curr.val);
        curr = curr.next;
    }
    return arr;
}

function listToTree(arr) {
    if (!arr || !arr.length) return null;
    let root = new TreeNode(arr[0]);
    let queue = [root];
    let i = 1;
    while (queue.length && i < arr.length) {
        let curr = queue.shift();
        if (curr) {
            if (i < arr.length && arr[i] !== null) {
                curr.left = new TreeNode(arr[i]);
                queue.push(curr.left);
            }
            i++;
            if (i < arr.length && arr[i] !== null) {
                curr.right = new TreeNode(arr[i]);
                queue.push(curr.right);
            }
            i++;
        }
    }
    return root;
}

function treeToList(root) {
    if (!root) return [];
    const res = [];
    const queue = [root];
    while (queue.length) {
        let curr = queue.shift();
        if (curr) {
            res.push(curr.val);
            queue.push(curr.left);
            queue.push(curr.right);
        } else {
            res.push(null);
        }
    }
    while (res.length && res[res.length - 1] === null) {
        res.pop();
    }
    return res;
}

function serializeVal(v) {
    if (v === undefined || v === null) return null;
    if (v instanceof ListNode) return linkedListToList(v);
    if (v instanceof TreeNode) return treeToList(v);
    return v;
}
`;

  return `${jsLibrary}
${studentCode}

function runHarness() {
    const input = fs.readFileSync(0, 'utf-8');
    const lines = input.split('\\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) return;
    
    let idx = 0;
    const sol = new Solution();
    while (idx < lines.length) {
        try {
${parseLines.join('\n')}
            ${retType !== 'void' ? `let res = sol.${funcName}(${argsList});` : `sol.${funcName}(${argsList}); let res = null;`}
            let paramsObj = {};
${params.map((p, idx) => `            paramsObj["${p.name}"] = serializeVal(arg${idx});
            paramsObj["arg${idx}"] = serializeVal(arg${idx});
            paramsObj["param${idx}"] = serializeVal(arg${idx});`).join('\n')}
            console.log(JSON.stringify({
                ret: serializeVal(res),
                params: paramsObj
            }));
        } catch (e) {
            console.error("Runtime Exception:", e);
            process.exit(1);
        }
    }
}

runHarness();
`;
}

function getJavaType(type: string): string {
  const norm = type.toLowerCase().replace(/\s+/g, '');
  if (norm === 'integer' || norm === 'int') return 'int';
  if (norm === 'long' || norm === 'longlong' || norm === 'long long') return 'long';
  if (norm === 'float') return 'float';
  if (norm === 'double') return 'double';
  if (norm === 'string') return 'String';
  if (norm === 'character' || norm === 'char') return 'char';
  if (norm === 'boolean' || norm === 'bool') return 'boolean';
  if (norm === 'integer[]' || norm === 'int[]') return 'int[]';
  if (norm === 'double[]') return 'double[]';
  if (norm === 'string[]') return 'String[]';
  if (norm === 'character[]' || norm === 'char[]') return 'char[]';
  if (norm === 'boolean[]' || norm === 'bool[]') return 'boolean[]';
  if (norm === 'integer[][]' || norm === 'int[][]') return 'int[][]';
  if (norm === 'listnode') return 'ListNode';
  if (norm === 'treenode') return 'TreeNode';
  if (norm === 'list<integer>') return 'List<Integer>';
  if (norm === 'list<string>') return 'List<String>';
  return 'String';
}

function getJavaParseFunc(type: string, argName: string): string {
  const norm = type.toLowerCase().replace(/\s+/g, '');
  if (norm === 'integer' || norm === 'int') return `Integer.parseInt(cleanLabel(${argName}))`;
  if (norm === 'long' || norm === 'longlong' || norm === 'long long') return `Long.parseLong(cleanLabel(${argName}))`;
  if (norm === 'float') return `Float.parseFloat(cleanLabel(${argName}))`;
  if (norm === 'double') return `Double.parseDouble(cleanLabel(${argName}))`;
  if (norm === 'string') return `parseString(cleanLabel(${argName}))`;
  if (norm === 'character' || norm === 'char') return `parseChar(cleanLabel(${argName}))`;
  if (norm === 'boolean' || norm === 'bool') return `Boolean.parseBoolean(cleanLabel(${argName}))`;
  if (norm === 'integer[]' || norm === 'int[]') return `parseIntArray(cleanLabel(${argName}))`;
  if (norm === 'double[]') return `parseDoubleArray(cleanLabel(${argName}))`;
  if (norm === 'string[]') return `parseStringArray(cleanLabel(${argName}))`;
  if (norm === 'character[]' || norm === 'char[]') return `parseCharArray(cleanLabel(${argName}))`;
  if (norm === 'boolean[]' || norm === 'bool[]') return `parseBoolArray(cleanLabel(${argName}))`;
  if (norm === 'integer[][]' || norm === 'int[][]') return `parseIntMatrix(cleanLabel(${argName}))`;
  if (norm === 'listnode') return `parseListNode(cleanLabel(${argName}))`;
  if (norm === 'treenode') return `parseTreeNode(cleanLabel(${argName}))`;
  if (norm === 'list<integer>') return `parseIntList(cleanLabel(${argName}))`;
  if (norm === 'list<string>') return `parseStringList(cleanLabel(${argName}))`;
  return `parseString(cleanLabel(${argName}))`;
}

function generateJavaHarness(studentCode: string, funcName: string, params: any[], retType: string): string {
  const cleanedCode = studentCode.replace(/\bpublic\s+class\s+Solution\b/g, 'class Solution');

  const argsList = params.map((_, idx) => `arg${idx}`).join(', ');

  const javaLibrary = `
import java.io.*;
import java.util.*;

class ListNode {
    int val;
    ListNode next;
    ListNode() {}
    ListNode(int val) { this.val = val; }
    ListNode(int val, ListNode next) { this.val = val; this.next = next; }
}

class TreeNode {
    int val;
    TreeNode left;
    TreeNode right;
    TreeNode() {}
    TreeNode(int val) { this.val = val; }
    TreeNode(int val, TreeNode left, TreeNode right) {
        this.val = val;
        this.left = left;
        this.right = right;
    }
}

public class Main {
    static class Parser {
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
        String nextLine() {
            try { return reader.readLine(); } catch (IOException e) { return null; }
        }
    }

    static String cleanLabel(String s) {
        if (s == null) return "";
        s = s.trim();
        if (s.contains("=")) {
            s = s.substring(s.indexOf("=") + 1).trim();
        }
        return s;
    }

    static int[] parseIntArray(String s) {
        s = cleanLabel(s);
        if (s.equals("[]")) return new int[0];
        s = s.substring(1, s.length() - 1);
        String[] parts = s.split(",");
        int[] res = new int[parts.length];
        for (int i = 0; i < parts.length; i++) {
            res[i] = Integer.parseInt(parts[i].trim());
        }
        return res;
    }
    
    static List<Integer> parseIntList(String s) {
        int[] arr = parseIntArray(s);
        List<Integer> res = new ArrayList<>();
        for (int x : arr) res.add(x);
        return res;
    }

    static double[] parseDoubleArray(String s) {
        s = cleanLabel(s);
        if (s.equals("[]")) return new double[0];
        s = s.substring(1, s.length() - 1);
        String[] parts = s.split(",");
        double[] res = new double[parts.length];
        for (int i = 0; i < parts.length; i++) {
            res[i] = Double.parseDouble(parts[i].trim());
        }
        return res;
    }

    static String parseString(String s) {
        s = cleanLabel(s);
        if (s.startsWith("\"") && s.endsWith("\"")) {
            s = s.substring(1, s.length() - 1);
        }
        return s;
    }

    static char parseChar(String s) {
        s = parseString(s);
        return s.length() > 0 ? s.charAt(0) : '\\0';
    }

    static String[] parseStringArray(String s) {
        s = cleanLabel(s);
        if (s.equals("[]")) return new String[0];
        s = s.substring(1, s.length() - 1);
        String[] parts = s.split(",");
        String[] res = new String[parts.length];
        for (int i = 0; i < parts.length; i++) {
            res[i] = parseString(parts[i]);
        }
        return res;
    }

    static char[] parseCharArray(String s) {
        String[] arr = parseStringArray(s);
        char[] res = new char[arr.length];
        for (int i = 0; i < arr.length; i++) {
            res[i] = arr[i].length() > 0 ? arr[i].charAt(0) : '\\0';
        }
        return res;
    }

    static boolean[] parseBoolArray(String s) {
        s = cleanLabel(s);
        if (s.equals("[]")) return new boolean[0];
        s = s.substring(1, s.length() - 1);
        String[] parts = s.split(",");
        boolean[] res = new boolean[parts.length];
        for (int i = 0; i < parts.length; i++) {
            res[i] = Boolean.parseBoolean(parts[i].trim());
        }
        return res;
    }

    static int[][] parseIntMatrix(String s) {
        s = cleanLabel(s);
        if (s.equals("[]") || s.equals("[[]]")) return new int[0][0];
        s = s.substring(1, s.length() - 1);
        List<int[]> rows = new ArrayList<>();
        int depth = 0;
        StringBuilder sb = new StringBuilder();
        for (char c : s.toCharArray()) {
            if (c == '[') {
                depth++;
                sb.setLength(0);
            } else if (c == ']') {
                depth--;
                rows.add(parseIntArray("[" + sb.toString() + "]"));
            } else {
                if (depth > 0) sb.append(c);
            }
        }
        return rows.toArray(new int[rows.size()][]);
    }

    static ListNode parseListNode(String s) {
        int[] arr = parseIntArray(s);
        if (arr.length == 0) return null;
        ListNode head = new ListNode(arr[0]);
        ListNode curr = head;
        for (int i = 1; i < arr.length; i++) {
            curr.next = new ListNode(arr[i]);
            curr = curr.next;
        }
        return head;
    }

    static TreeNode parseTreeNode(String s) {
        s = cleanLabel(s);
        if (s.equals("[]") || s.equals("[null]")) return null;
        s = s.substring(1, s.length() - 1);
        String[] parts = s.split(",");
        if (parts.length == 0 || parts[0].trim().equals("null") || parts[0].trim().isEmpty()) return null;
        
        TreeNode root = new TreeNode(Integer.parseInt(parts[0].trim()));
        Queue<TreeNode> q = new LinkedList<>();
        q.add(root);
        int i = 1;
        while (!q.isEmpty() && i < parts.length) {
            TreeNode curr = q.poll();
            if (curr != null) {
                String leftVal = parts[i].trim();
                if (!leftVal.equals("null") && !leftVal.isEmpty()) {
                    curr.left = new TreeNode(Integer.parseInt(leftVal));
                    q.add(curr.left);
                }
                i++;
                if (i < parts.length) {
                    String rightVal = parts[i].trim();
                    if (!rightVal.equals("null") && !rightVal.isEmpty()) {
                        curr.right = new TreeNode(Integer.parseInt(rightVal));
                        q.add(curr.right);
                    }
                    i++;
                }
            }
        }
        return root;
    }

    static String serialize(Object obj) {
        if (obj == null) return "null";
        if (obj instanceof int[]) return Arrays.toString((int[]) obj).replace(" ", "");
        if (obj instanceof double[]) return Arrays.toString((double[]) obj).replace(" ", "");
        if (obj instanceof String[]) return Arrays.toString((String[]) obj).replace(" ", "");
        if (obj instanceof ListNode) {
            StringBuilder sb = new StringBuilder("[");
            ListNode curr = (ListNode) obj;
            while (curr != null) {
                sb.append(curr.val).append(curr.next != null ? "," : "");
                curr = curr.next;
            }
            return sb.append("]").toString();
        }
        if (obj instanceof TreeNode) {
            TreeNode root = (TreeNode) obj;
            List<String> res = new ArrayList<>();
            Queue<TreeNode> q = new LinkedList<>();
            q.add(root);
            while (!q.isEmpty()) {
                TreeNode curr = q.poll();
                if (curr != null) {
                    res.add(String.valueOf(curr.val));
                    q.add(curr.left);
                    q.add(curr.right);
                } else {
                    res.add("null");
                }
            }
            while (!res.isEmpty() && res.get(res.size() - 1).equals("null")) {
                res.remove(res.size() - 1);
            }
            return res.toString().replace(" ", "");
        }
        if (obj instanceof int[][]) {
            int[][] m = (int[][]) obj;
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < m.length; i++) {
                sb.append(Arrays.toString(m[i]).replace(" ", ""));
                if (i + 1 < m.length) sb.append(",");
            }
            return sb.append("]").toString();
        }
        if (obj instanceof List) {
            return obj.toString().replace(" ", "");
        }
        if (obj instanceof Boolean) {
            return obj.toString().toLowerCase();
        }
        return obj.toString();
    }
    
    public static void main(String[] args) {
        Parser parser = new Parser();
        Solution sol = new Solution();
        while (true) {
            String initialLine = parser.nextLine();
            if (initialLine == null) break;
            if (initialLine.trim().isEmpty()) continue;
            
            try {
`;

  let javaBody = ``;
  params.forEach((p, idx) => {
    const javaType = getJavaType(p.type);
    if (idx === 0) {
      const parseCall = getJavaParseFunc(p.type, 'initialLine');
      javaBody += `                ${javaType} arg0 = ${parseCall};\n`;
    } else {
      const parseCall = getJavaParseFunc(p.type, `line${idx}`);
      javaBody += `                String line${idx} = parser.nextLine();\n`;
      javaBody += `                if (line${idx} == null) break;\n`;
      javaBody += `                ${javaType} arg${idx} = ${parseCall};\n`;
    }
  });

  const javaFooter = `
                ${getJavaType(retType)} res = sol.${funcName}(${argsList});
                System.out.println(serialize(res));
            } catch (Exception e) {
                System.err.println("Runtime Exception: " + e.getMessage());
                System.exit(1);
            }
        }
    }
}
`;

  return `${cleanedCode}
${javaLibrary}
${javaBody}
${javaFooter}
`;
}
