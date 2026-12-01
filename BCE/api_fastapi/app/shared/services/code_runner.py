import base64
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

WANDBOX_COMPILERS: dict[str, str] = {
    "cpp": "gcc-13.2.0",
    "cpp17": "gcc-13.2.0",
    "c": "gcc-13.2.0-c",
    "python": "cpython-3.12.7",
    "python3": "cpython-3.12.7",
    "java": "openjdk-jdk-21+35",
}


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

    if j0_id is not None:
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
                timeout=5.0,
            )
            if resp.is_success:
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
        except httpx.HTTPError:
            pass

    compiler = WANDBOX_COMPILERS.get(lang_key)
    if compiler:
        try:
            resp = await client.post(
                "https://wandbox.org/api/compile.json",
                json={"code": source_code, "compiler": compiler, "stdin": stdin},
                timeout=6.0,
            )
            if resp.is_success:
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
        except httpx.HTTPError:
            pass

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

