"""Recreate measured plugin archives from an existing full Git clone.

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
    "17": ("c97498ea2fa88249aa143fd3f8d17125f82ccdbf",
           "b0782905ea2c89390182020146c9fa7eafecd4759fff4222ff7c170a2f5dbdbe"),
    "18": ("22479115df83d1704ff506ca03410830ed1fbb69",
           "d6c5f0ebe5e5992efaf80c8f47d0dadcd4964f7b995caaa920bf055f9bfe9cc5"),
    "19": ("6cccb2c5c4ab1e75c6c437fadee8f6c5531ef4ef",
           "94de55f2abb38685f1b4abbfdeca1d3b3bae14ea7c2798e7c9d2fd5a8704fb56"),
    "20": ("0a317c4cbf0dd4bd34ebcf1771d8b026a40cb4f6",
           "aca9826e888cfab2922127ee120029ba6dabea5b14b15a8243a7413ab512e9ee"),
    "21": ("21596dc1f2e77f29aeb6e64248735123a48a79e3",
           "354af28698ad58b28b309ddaf20dfe35e98aa4da57109bd19e7949f8757a053e"),
    "22": ("a5a4a885a82378270caacfe4e5fb646ecb69ed58",
           "d792131839f7dc436d3ae17ad81fe3a49aa4c4d58e9235127f8b065a5befa33d"),
    "23": ("bf65524db034592044a62e8df8410e2fc4f837ac",
           "0e42c3e7387edd3dedc7b53eaedb53d83a4498026d58714f6340314c2e6cc5e0"),
    "24": ("829867777c8466338bed9f588f93c02ecf6fb4c5",
           "e6cbfd15069b18dc36ea5c7986c51f872fb10c0b0fbfc3e1642a01918a4f629b"),
    "25": ("21a708f08fececc5edaf14e0a8062f443397e84f",
           "7b497003f2bd266187f31bcbaf53157e7d48c98302594914c9cd437500c1eaab"),
    "26": ("f1c4138478d70951583d9d36075d7ab9686720b5",
           "d63c34e17000347823a81715a14c83b2565116ad4cc2efe415947e25e62217f1"),
    "27": ("6f95eff9aef3a8bf7dd22be96cc7a58b6f4d425c",
           "81c8f9d1285ec997db2f5ace344e008a2bb0d030ee5b7818c2871944cde23c69"),
    "28": ("25319cbaa6c2a3b2896944e72aba1c88307c7114",
           "014a479b8f8867cd7926ec7cd20490a073f836827b4c6f6e0d46a38078cac13f"),
    "29": ("da09a6a227a950d2ef5b43615faa59a550cd445f",
           "2d226b970ec72f2b54fc9259fad3dd9bd9ff4958171a4b8936e3f4bd411b3afb"),
    "30": ("368f09ee6ad1e72febe90e2f8aa9cf6bdffb5ef2",
           "37bebde1ef954a60df8a1d5dcf6912a1522a8096d039e50617d18fd82d773e39"),
    "32": ("858bb8d04f3695ce9c75d7da2df2981b1862bbc9",
           "a34e631ab2d6d63770ea0843669a34ccd7c58c908aa5b5444cd6604b8bd6bb32"),
    "33": ("616c0ed8c7e12796706831cae66425274c27a18a",
           "7bd17fa937aab474123d1cf09fdcca0b5a680ecb6f9ca9a655978a8c46741d36"),
    "34": ("50b4cc1062210e5f0b5749d182df3666a79d4574",
           "19ec70ad422fc33338b7b669e2420113b667898f13b0ab16aac054697aa43889"),
    "35": ("1a4e85febf80ae3c6889068ae305e5daa1bffb08",
           "c4bc990bd10aee9dceb4a703fa2933cab40d4117630a610d32daabdd39038ebd"),
    "36": ("0b58a817287dc8cb3fe6957cdd58e244c2c4bd42",
           "cf38c7d4fca2268122194090ec6a7046980c3c4f60f1f8c8e1a166009db6a436"),
    "36-ack": ("7a525de3bf78096b836f4d1987a6a1c58cc8868f",
               "d2c5512273940e29a8a087b376f9b5f01ea804989c73c11e3429b7761790d22b"),
    "37": ("89071a183d823e7e896bb97303f20dae4265132c",
           "582cbefe917cf515e0658e62521e56c9e89aa4c894fcd828f5e48587e315f53e"),
    "38": ("2dae9d264563ac4249a3ccc31001ce3ba85bda49",
           "547089c70a7c4f7b4cf29efeb36b112679e2b0f51386c09bef6c221cfe3696a8"),
    "39": ("b051b6d5d1f5bc3336faad1cc2650588428daa8c",
           "579c32858217d69c74496290f99f6005b24950b498ec67693dde116f23862481"),
    "40": ("e690fe4dcaed5a52a7c886cb8057f968aa81d3b4",
           "ea5f804d912aaaf720de2511746b29ac8bb08f79da7705824cac71ee18665ee7"),
    "41": ("eaf78e6504e93dee1fbb68f3c589208696bea083",
           "32789d9a63af01f002d0b2e5c383bdb11451c26324b1b61d1f2ecb6ff6198635"),
    "42": ("d05419cde1f3a5c75c7f4ac914e5cef6417d4343",
           "350ac62aa6b6bb797ab70262d59c6f99de28557a4aff57daf7c70b62b7a3ccce"),
    "43": ("a66c4a2580890a9b69a635e5d073f2b802b7669f",
           "4ff97e1c6374e3f7ca003034bc6d01735622c04e36d4345418cf626ce433ce0d"),
    "44": ("fe171bedeb1e9469d4ce18ca4aad6948135cb04a",
           "318c1d12f7fa5941b77df03d219f2da51d663cbecddc42ede66803bbd5a69396"),
    "45": ("4102a3e1d343ba3ef5ef52797edd4ca4093e6dd9",
           "df21e270c6b6078f1a0b5fc3a045eea0bb804fc90710b6566e365f9fd6ef7843"),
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
        name = f"dsh-mind-mem-plugin-0.13.0-rc.{version.removesuffix('-ack')}.tgz"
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
