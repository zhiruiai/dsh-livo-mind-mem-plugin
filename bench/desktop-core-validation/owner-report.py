"""Keep the four native lookup results verbatim. Hash free-form acknowledgments."""
import argparse
import hashlib
import json
from pathlib import Path


def public_report(path):
    source = json.loads(path.read_text(encoding="utf8"))
    for row in source["rows"]:
        reply = row.pop("acknowledgement")
        row["acknowledgementChars"] = len(reply)
        row["acknowledgementSha256"] = hashlib.sha256(reply.encode()).hexdigest()
    return source


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("baseline", type=Path)
parser.add_argument("candidate", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
report = {
    "measure": "Exact native lookup in a new DSH process after each natural-language statement.",
    "readerProfile": "Local Qwen, with unused tool plugins disabled as in the Chinese host matrix.",
    "initialSetup": (
        "Separate initial full-tool-profile setup trials failed before scoring: "
        "RC13 first write timed out at 180 seconds, RC14 first write exited 1. "
        "No lookup or scored answer from those attempts was discarded."
    ),
    "baseline": public_report(args.baseline),
    "candidate": public_report(args.candidate),
}
with args.output.open("x", encoding="utf8", newline="\n") as stream:
    json.dump(report, stream, ensure_ascii=False, indent=2)
    stream.write("\n")
