"""Recreate the frozen Windows RC14 evaluation package from its Git commit."""
import argparse
import hashlib
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

COMMIT = "90da55c41855292d20c2d0757ebe14f25f6be692"
SHA256 = "e468b28700f3d0628b67cf16ae9d5aff3c9b5ec45a4d8866f3d214a1952cc02f"
# These existing files had CRLF line endings in the original packaging checkout.
CRLF = (
    "DESIGN.md", "OPERATIONS.md", "storage.mjs",
    "bench/c3-holdout-v3/metrics.json", "bench/cmrc-holdout-v3/metrics.json",
    "bench/c3-mem0-infer-v3/summary.json", "bench/c3-mem0-infer-v3/repair16k/summary.json",
    "bench/compat-0112/final-rows.json", "bench/compat-0112/paired.json",
    "bench/compat-0112/summary.json", "bench/longmem-holdout-011/metrics.json",
)


def repack(output):
    repo = Path(__file__).resolve().parents[2]
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        raise RuntimeError("npm is required")
    with tempfile.TemporaryDirectory(prefix="dsh-rc14-pack-") as temp:
        home = Path(temp)
        source = home / "source"
        source.mkdir()
        archive = home / "source.tar"
        subprocess.run(["git", "-c", "core.autocrlf=false", "archive", "--format=tar",
                        "-o", str(archive), COMMIT], cwd=repo, check=True)
        with tarfile.open(archive) as tar:
            tar.extractall(source, filter="data")
        for relative in CRLF:
            path = source / relative
            path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
        subprocess.run([npm, "pack", "--ignore-scripts", "--silent", "--pack-destination",
                        str(home)], cwd=source, check=True)
        package, = home.glob("*.tgz")
        data = package.read_bytes()
        if hashlib.sha256(data).hexdigest() != SHA256:
            raise ValueError("Packed bytes differ from the tested artifact")
        with output.open("xb") as result:
            result.write(data)
        print(SHA256, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New .tgz path in an existing directory")
    repack(parser.parse_args().output)
