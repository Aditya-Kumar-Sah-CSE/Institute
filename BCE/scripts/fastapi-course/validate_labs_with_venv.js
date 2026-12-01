/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Automated Python .venv Validation Harness for Every Interactive Lab & TestScript.
 * Runs all curriculum solutions, runnable starter FastAPI apps, and testScript assertions
 * against the real local Python 3.12 virtual environment (`BCE/fastapi-lab/.venv`).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const VENV_PY = path.join(__dirname, '..', '..', 'fastapi-lab', '.venv', 'Scripts', 'python.exe');

function collectAllLessons() {
  const meta = require('../../src/features/courses/data/fastapi-mastery/meta.json');
  const mcqs = require('../../src/features/courses/data/fastapi-mastery/mcqs.json');
  const { makeOrientationSteps, chaptersPart1 } = require('./data/chapters_vol1_part1');
  const { chaptersPart2 } = require('./data/chapters_vol1_part2');
  const { projectsVol2, makeAppendixLesson } = require('./data/projects_vol2');

  return [
    { week: 1, title: '0. Course Setup, Virtual Env (.venv) & Swagger Studio', steps: makeOrientationSteps(meta) },
    ...chaptersPart1,
    ...chaptersPart2,
    ...projectsVol2,
    makeAppendixLesson(meta, mcqs),
  ];
}

const RUNNER_PY = `
import contextlib, io, json, os, shutil, sys, tempfile, traceback, types

payload = json.loads(sys.stdin.read())
out_path = sys.argv[1]
work_dir = tempfile.mkdtemp(prefix="fastapi_course_check_")
orig_cwd = os.getcwd()
os.chdir(work_dir)
sys.path.insert(0, work_dir)

results = []
try:
    for idx, item in enumerate(payload):
        step_id = item["id"]
        title = item["title"]
        code = item["code"]
        test_script = item.get("testScript") or ""
        run_mode = item.get("runMode") or "none"

        # Isolate module & cwd DB state per step (Windows-safe directory name)
        step_dir = os.path.join(work_dir, f"step_{idx}")
        os.makedirs(step_dir, exist_ok=True)
        os.chdir(step_dir)
        mod = types.ModuleType("main")
        mod.__file__ = os.path.join(step_dir, "main.py")
        sys.modules["main"] = mod
        ns = mod.__dict__
        buf = io.StringIO()

        try:
            with contextlib.redirect_stdout(buf):
                exec(compile(code, "main.py", "exec"), ns)
                if test_script.strip():
                    exec(compile(test_script, "test_script.py", "exec"), ns)
            if test_script.strip():
                checks = ns.get("__test_results__", [])
                failed = [c for c in checks if not c.get("passed")]
                if not checks:
                    results.append({"id": step_id, "title": title, "ok": False, "error": "No __test_results__ produced"})
                elif failed:
                    results.append({"id": step_id, "title": title, "ok": False, "error": json.dumps(failed)})
                else:
                    results.append({"id": step_id, "title": title, "ok": True, "checks": len(checks)})
            elif run_mode == "fastapi":
                app = ns.get("app")
                if app is None:
                    results.append({"id": step_id, "title": title, "ok": False, "error": "FastAPI app instance missing"})
                else:
                    schema = app.openapi()
                    results.append({"id": step_id, "title": title, "ok": True, "paths": len(schema.get("paths", {}))})
            else:
                results.append({"id": step_id, "title": title, "ok": True, "checks": 0, "stdout": buf.getvalue().strip()})
        except Exception:
            results.append({"id": step_id, "title": title, "ok": False, "error": traceback.format_exc()})
finally:
    os.chdir(orig_cwd)
    shutil.rmtree(work_dir, ignore_errors=True)

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(results, f)
`;

function main() {
  if (!fs.existsSync(VENV_PY)) {
    throw new Error(`Virtual env Python not found at ${VENV_PY}`);
  }

  const lessons = collectAllLessons();
  const cases = [];

  for (const lesson of lessons) {
    for (const step of lesson.steps || []) {
      if (step.runMode !== 'fastapi' && step.runMode !== 'python' && !step.testScript) continue;
      // Validate solutionCode when provided; otherwise starterCode (or first example)
      const code = step.solutionCode || step.starterCode || (step.examples?.[0]?.code ?? '');
      if (!code.trim()) continue;
      cases.push({
        id: `${lesson.title.slice(0, 12)} :: ${step.id}`,
        title: step.title,
        runMode: step.runMode || 'none',
        code,
        testScript: step.testScript || '',
      });
    }
  }

  const tmpScript = path.join(os.tmpdir(), `validate_fastapi_labs_${Date.now()}.py`);
  const tmpOut = path.join(os.tmpdir(), `validate_fastapi_out_${Date.now()}.json`);
  fs.writeFileSync(tmpScript, RUNNER_PY, 'utf8');

  try {
    const proc = spawnSync(VENV_PY, [tmpScript, tmpOut], {
      input: JSON.stringify(cases),
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    });
    if (proc.error) throw proc.error;
    if (proc.status !== 0) {
      throw new Error(`Python runner failed (${proc.status}): ${proc.stderr || proc.stdout}`);
    }
    const results = JSON.parse(fs.readFileSync(tmpOut, 'utf8'));
    const failures = results.filter((r) => !r.ok);
    console.log(`Validated ${results.length} interactive steps in Python 3.12 .venv (${results.length - failures.length} passed, ${failures.length} failed).`);
    if (failures.length > 0) {
      for (const f of failures) {
        console.error(`FAIL [${f.id}] ${f.title}:\n${f.error}`);
      }
      process.exit(1);
    }
  } finally {
    if (fs.existsSync(tmpScript)) fs.unlinkSync(tmpScript);
    if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  }
}

main();
