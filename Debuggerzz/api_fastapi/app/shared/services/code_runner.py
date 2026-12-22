import base64
import re
import time
from typing import Literal
import httpx

JUDGE0_LANG_MAP: dict[str, int] = {
    "cpp": 54,
    "cpp17": 54,
    "c": 50,
    "python": 71,
    "python3": 71,
    "java": 62,
}

GODBOLT_COMPILERS: dict[str, tuple[str, str]] = {
    "cpp": ("g132", "-std=c++17"),
    "cpp17": ("g132", "-std=c++17"),
    "c": ("cg132", ""),
    "python": ("python312", ""),
    "python3": ("python312", ""),
    "java": ("java2100", ""),
}

WANDBOX_COMPILERS: dict[str, str] = {
    "cpp": "gcc-13.2.0",
    "cpp17": "gcc-13.2.0",
    "c": "gcc-13.2.0-c",
    "python": "cpython-3.13.18",
    "python3": "cpython-3.13.18",
    "java": "openjdk-jdk-21+35",
}

_ANSI_RE = re.compile(r"\x1b\[[0-9;]*[a-zA-Z]")
_ENGINE_COOLDOWN_UNTIL: dict[str, float] = {}
_COOLDOWN_SECONDS = 60.0


async def execute_remote_sandboxed(
    client: httpx.AsyncClient,
    *,
    language: str,
    code: str,
    stdin: str = "",
    cpu_limit_sec: int = 3,
) -> dict[str, object]:
    """
    Pooled HTTPX execution dispatch for compiled/interpreted languages (C++, Python, Java)
    via external Judge0 CE -> Wandbox fallback so heavy compilation never blocks API workers.
    JavaScript / Node execution belongs in WebContainer (/node) rather than host V8 VMs.
    """
    lang_key = language.strip().lower()
    if lang_key in {"javascript", "js", "node"}:
        return {
            "status": "UNSUPPORTED_SERVER_RUNTIME",
            "stdout": "",
            "stderr": "Execute JavaScript/Node.js inside the client WebContainer Playground (/node).",
            "compileStdout": "",
            "compileStderr": "",
            "exitCode": 1,
            "executionTimeMs": 0,
            "tier": "client_webcontainer_required",
        }

    t0 = time.perf_counter()
    source_code = code.replace("public class ", "class ") if lang_key == "java" else code
    j0_id = JUDGE0_LANG_MAP.get(lang_key)
    now = time.monotonic()

    if j0_id is not None and now >= _ENGINE_COOLDOWN_UNTIL.get("judge0", 0.0):
        try:
            payload = {
                "language_id": j0_id,
                "source_code": base64.b64encode(source_code.encode("utf-8")).decode("ascii"),
                "stdin": base64.b64encode(stdin.encode("utf-8")).decode("ascii"),
                "cpu_time_limit": max(1, min(5, cpu_limit_sec)),
            }
            resp = await client.post(
                "https://ce.judge0.com/submissions?wait=true&base64_encoded=true",
                json=payload,
                timeout=4.5,
            )
            if resp.is_success:
                _ENGINE_COOLDOWN_UNTIL.pop("judge0", None)
                data = resp.json()
                decode_b64 = lambda v: base64.b64decode(v).decode("utf-8", errors="replace") if v else ""
                status_id = (data.get("status") or {}).get("id", 0)
                status_str: Literal[
                    "SUCCESS", "COMPILATION_ERROR", "TIME_LIMIT_EXCEEDED", "RUNTIME_ERROR"
                ] = "SUCCESS"
                exit_code = 0
                if status_id == 6:
                    status_str = "COMPILATION_ERROR"
                    exit_code = 1
                elif status_id == 5:
                    status_str = "TIME_LIMIT_EXCEEDED"
                    exit_code = 124
                elif status_id not in (3, 4):
                    status_str = "RUNTIME_ERROR"
                    exit_code = 1

                compile_out = decode_b64(data.get("compile_output"))
                stderr_out = decode_b64(data.get("stderr"))
                return {
                    "status": status_str,
                    "stdout": decode_b64(data.get("stdout")),
                    "stderr": stderr_out or (compile_out if status_str == "COMPILATION_ERROR" else ""),
                    "compileStdout": "",
                    "compileStderr": compile_out,
                    "exitCode": exit_code,
                    "executionTimeMs": int((time.perf_counter() - t0) * 1000),
                    "tier": "judge0",
                }
            if resp.status_code >= 500 or resp.status_code == 429:
                _ENGINE_COOLDOWN_UNTIL["judge0"] = now + _COOLDOWN_SECONDS
        except httpx.HTTPError:
            _ENGINE_COOLDOWN_UNTIL["judge0"] = now + _COOLDOWN_SECONDS

    gb = GODBOLT_COMPILERS.get(lang_key)
    if gb is not None and time.monotonic() >= _ENGINE_COOLDOWN_UNTIL.get("godbolt", 0.0):
        gb_id, gb_args = gb
        try:
            resp = await client.post(
                f"https://godbolt.org/api/compiler/{gb_id}/compile",
                headers={"Accept": "application/json"},
                json={
                    "source": source_code,
                    "options": {
                        "userArguments": gb_args,
                        "executeParameters": {"args": [], "stdin": stdin},
                        "compilerOptions": {"executorRequest": True},
                    },
                },
                timeout=10.0,
            )
            if resp.is_success:
                _ENGINE_COOLDOWN_UNTIL.pop("godbolt", None)
                gd = resp.json()
                join_lines = lambda arr: _ANSI_RE.sub(
                    "", "\n".join(str(x.get("text", "")) for x in (arr or []) if isinstance(x, dict))
                )
                build_res = gd.get("buildResult") or {}
                build_code = int(build_res.get("code") or 0)
                did_exec = bool(gd.get("didExecute"))
                timed_out = bool(gd.get("timedOut") or build_res.get("timedOut"))
                exit_code = int(gd.get("code")) if isinstance(gd.get("code"), int) else build_code
                stdout_txt = join_lines(gd.get("stdout"))
                stderr_txt = join_lines(gd.get("stderr"))
                build_stdout = join_lines(build_res.get("stdout"))
                build_stderr = join_lines(build_res.get("stderr"))
                status_str = "SUCCESS"
                if timed_out:
                    status_str = "TIME_LIMIT_EXCEEDED"
                elif not did_exec and build_code != 0:
                    status_str = "COMPILATION_ERROR"
                elif did_exec and exit_code != 0:
                    status_str = "RUNTIME_ERROR"
                return {
                    "status": status_str,
                    "stdout": f"{stdout_txt}\n" if stdout_txt else "",
                    "stderr": (build_stderr or build_stdout or stderr_txt)
                    if status_str == "COMPILATION_ERROR"
                    else stderr_txt,
                    "compileStdout": build_stdout,
                    "compileStderr": build_stderr,
                    "exitCode": exit_code,
                    "executionTimeMs": int((time.perf_counter() - t0) * 1000),
                    "tier": "godbolt",
                }
            if resp.status_code >= 500 or resp.status_code == 429:
                _ENGINE_COOLDOWN_UNTIL["godbolt"] = time.monotonic() + _COOLDOWN_SECONDS
        except httpx.HTTPError:
            _ENGINE_COOLDOWN_UNTIL["godbolt"] = time.monotonic() + _COOLDOWN_SECONDS

    compiler = WANDBOX_COMPILERS.get(lang_key)
    if compiler and time.monotonic() >= _ENGINE_COOLDOWN_UNTIL.get("wandbox", 0.0):
        try:
            resp = await client.post(
                "https://wandbox.org/api/compile.json",
                json={"code": source_code, "compiler": compiler, "stdin": stdin},
                timeout=15.0,
            )
            if resp.is_success:
                _ENGINE_COOLDOWN_UNTIL.pop("wandbox", None)
                wb = resp.json()
                code_int = int(wb.get("status", "1")) if str(wb.get("status", "")).isdigit() else 1
                return {
                    "status": "SUCCESS" if code_int == 0 else "RUNTIME_ERROR",
                    "stdout": wb.get("program_output") or "",
                    "stderr": wb.get("program_error") or wb.get("compiler_error") or "",
                    "compileStdout": wb.get("compiler_output") or "",
                    "compileStderr": wb.get("compiler_error") or "",
                    "exitCode": code_int,
                    "executionTimeMs": int((time.perf_counter() - t0) * 1000),
                    "tier": "wandbox",
                }
            if resp.status_code >= 500 or resp.status_code == 429:
                _ENGINE_COOLDOWN_UNTIL["wandbox"] = time.monotonic() + _COOLDOWN_SECONDS
        except httpx.HTTPError:
            _ENGINE_COOLDOWN_UNTIL["wandbox"] = time.monotonic() + _COOLDOWN_SECONDS

    return {
        "status": "SYSTEM_ERROR",
        "stdout": "",
        "stderr": "Remote execution engines temporarily unreachable.",
        "compileStdout": "",
        "compileStderr": "",
        "exitCode": 1,
        "executionTimeMs": int((time.perf_counter() - t0) * 1000),
        "tier": "unavailable",
    }

