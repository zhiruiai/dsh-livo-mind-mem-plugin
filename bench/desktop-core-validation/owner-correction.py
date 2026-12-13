"""Exercise two Chinese ownership boundaries in fresh real DSH sessions."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile


def run(archive, cli, output):
    assert not output.exists()
    with tempfile.TemporaryDirectory(prefix="dsh-owner-check-") as temp:
        root = Path(temp)
        workspace = root / "workspace"
        workspace.mkdir()
        home = root / "profile"
        env = {**os.environ, "DSH_HOME": str(home), "DSH_OWNER_READER": "local"}

        def dsh(*args, required=True):
            result = subprocess.run(["node", cli, *args], cwd=workspace, env=env,
                                    capture_output=True, timeout=180, encoding="utf8")
            if required and result.returncode:
                raise RuntimeError(f"DSH exited {result.returncode}: {result.stderr[-1000:]}")
            return result.stdout.strip() if required else result

        version = dsh("--version")
        dsh("headless", "--dump-config")
        dsh("plugin", "--profile", "headless", "add", "file:" + str(archive.resolve()))
        installed = home / "profiles/headless/node_modules/dsh-mind-mem-plugin"
        reader = root / "reader.json"
        reader.write_text(json.dumps([
            {"id": "llm-pi-ai", "config": {"providers": {"local-reader": {
                "api": "openai-completions", "baseURL": "http://127.0.0.1:19942/v1",
                "apiKeyEnv": "DSH_OWNER_READER", "models": [
                    {"id": "qwen-1.5b", "name": "qwen-1.5b", "contextWindow": 8192, "maxTokens": 128}
                ]}}}},
            {"id": "agent-default-model", "config": {"provider": "local-reader", "model": "qwen-1.5b"}},
            *[{"id": plugin, "disabled": True} for plugin in (
                "session-title-llm", "tool-plugin-manager", "tool-working-directory", "tool-bash",
                "tool-pwsh", "tool-jobs", "tool-fs", "tool-fs-search", "agent-instructions",
                "skill-filesystem", "tool-skill", "plan-mode", "tool-subagent-control",
                "tool-subagent", "tool-subagent-fork", "tool-workflow", "tool-todo",
                "tool-goal", "tool-web",
            )],
            {"id": "system-prompt", "config": {"personaPrefix": "用户陈述请简短确认。"}},
        ], ensure_ascii=False), encoding="utf8")
        args = ("headless", "--patch", installed / "headless-admin.patch.yml",
                "--patch", installed / "chinese-local.patch.yml", "--patch", reader,
                "--approval-policy", "never")
        rows = []
        for statement, expected in [
            ("我的座位是东排。她的座位不是南排，而是北排。", "东排"),
            ("我的座位不是东排，而是北排。", "北排"),
        ]:
            write = dsh(*args, "--", statement, required=False)
            stored = dsh(*args, "--", "/mindmem get 座位")
            rows.append(dict(statement=statement, acknowledgement=write.stdout.strip(),
                             writeExitCode=write.returncode,
                             command="/mindmem get 座位", expected=expected,
                             actual=stored, passed=write.returncode == 0 and stored == expected))
        result = dict(cli=version, reader="qwen-1.5b",
                      packageSha256=hashlib.sha256(archive.read_bytes()).hexdigest(), rows=rows)
        with output.open("x", encoding="utf8", newline="\n") as stream:
            json.dump(result, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
        return all(row["passed"] for row in rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("cli", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    raise SystemExit(0 if run(args.archive, args.cli, args.output) else 1)
