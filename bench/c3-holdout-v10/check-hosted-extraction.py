"""Summarize the extra native Mem0 run with the same hosted model used by DSH."""
from hashlib import sha256
import json
from pathlib import Path

suite = Path(__file__).resolve().parent
manifest = (suite / "infer-manifest.json").read_bytes()
protocol = json.loads((suite / "protocol.json").read_bytes())
assert sha256(manifest).hexdigest() == protocol["infer_sha256"]
ids = json.loads(manifest)["ids"]
source = suite / "infer-sodu" / "rows.jsonl"
rows = [json.loads(line) for line in source.read_bytes().splitlines() if line]
assert len(ids) == len(rows) == 16 and ids == [r["id"] for r in rows]
report = []
for row in rows:
    audit = row["audit"]
    calls = audit["llm"]
    assert len(calls) >= 1 and audit["embedCalls"] > 0
    assert not audit["transportErrors"] and not audit["sdkErrors"]
    for call in calls:
        assert (call["model"], call["status"], call["shape"], call["finish"]) == (
            "sodu-prd-medium", 200, "sdk-schema", "stop"
        )
        assert len(call["promptHash"]) == len(call["resultHash"]) == 64
    report.append({
        "id": row["id"], "stored": row["stored"], "embeddingRequests": audit["embedCalls"],
        "llmRequests": len(calls), "resultHashes": [call["resultHash"] for call in calls],
        "contextSha256": sha256(row["context"].encode("utf-8")).hexdigest(),
    })
result = {
    "comparison": "Mem0 OSS 3.3.1 infer:true, the preregistered 16 scenes; additional hosted extractor",
    "extractor": "sodu-prd-medium", "embeddings": "local BGE-small-zh-v1.5",
    "manifestSha256": protocol["infer_sha256"], "stored": sum(r["stored"] for r in rows),
    "sdkSchemaAndStop": sum(r["llmRequests"] for r in report), "rows": report,
}
output = suite / "host-extraction-audit.json"
output.write_bytes((json.dumps(result, indent=2) + "\n").encode("utf-8"))
print("Verified", len(report), "scenes and", result["stored"], "new memories")
