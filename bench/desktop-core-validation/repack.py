"""Recreate the measured RC14–16 archives from an existing full Git clone.

Use Python 3.12+ and npm 11.16.0. No checkout, dependency install or lifecycle
scripts. The committed lib/ is what ships to DSH users installing from Git.
"""
import argparse
from hashlib import sha256
import io
from pathlib import Path
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
PACKAGES = {
    "14": ("34c8c3fe02e1fe11fd2f44d5f95869920128d376",
           "fda3d4013e97268457edf1e5705ade936df2f0fdafc648c39cf8e983dca88a01"),
    "15": ("a03e2b020b9a8a87cf192b8dea0c8bc4208fd812",
           "6026ff2d5fa0074b11100cfb231b95499ebf8679f28d7df84eef6d0a55706e22"),
    "16": ("f01f2ac760b50135a6de91ad134eb465cc4c24c2",
           "7d45b7b2354a2a61184b3672c3fcd8ac018e56958e19b402cd89249ad0edd3eb"),
}
# These eleven pre-existing files were still CRLF on the measurement machine
# after the repository adopted LF. Restore bytes only in a temporary export.
CRLF = (
    "DESIGN.md", "OPERATIONS.md", "storage.mjs",
    "bench/c3-holdout-v3/metrics.json",
    "bench/c3-mem0-infer-v3/repair16k/summary.json",
    "bench/c3-mem0-infer-v3/summary.json",
    "bench/cmrc-holdout-v3/metrics.json",
    "bench/compat-0112/final-rows.json",
    "bench/compat-0112/paired.json",
    "bench/compat-0112/summary.json",
    "bench/longmem-holdout-011/metrics.json",
)


def pack(version, target):
    ref, expected = PACKAGES[version]
    archive = subprocess.check_output(["git", "archive", "--format=tar", ref], cwd=ROOT)
    with TemporaryDirectory(prefix="dsh-repack-") as directory:
        work = Path(directory)
        with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as source:
            source.extractall(work, filter="data")
        for relative in CRLF:
            path = work / relative
            path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
        subprocess.run([shutil.which("npm.cmd") or "npm", "pack", "--ignore-scripts", "--silent"],
                       cwd=work, check=True)
        name = f"dsh-mind-mem-plugin-0.13.0-rc.{version}.tgz"
        data = (work / name).read_bytes()
        actual = sha256(data).hexdigest()
        if actual != expected:
            raise ValueError(f"{name} SHA-256 mismatch: {actual}. Check npm version and platform.")
        target.mkdir(parents=True, exist_ok=True)
        with (target / name).open("xb") as output:
            output.write(data)
        print(name, actual, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", choices=PACKAGES.keys())
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    pack(args.version, args.directory)
