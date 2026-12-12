"""Fetch the four byte-pinned benchmark packages to the paths used in the guides."""
from hashlib import sha256
from pathlib import Path
from urllib.request import Request, urlopen

dist = Path(__file__).resolve().parents[2] / "dist"
releases = "https://github.com/zhiruiai/dsh-livo-mind-mem-plugin/releases/download/"
pins = {
    6: "a4f3ff718919e30a8ebc48aa50512c07d3300b82400f11a8bfd343baafbd1f41",
    7: "1110670aa7e03726e34c0f94d12b56ac02984f6e0228517f4d8bd1e60d5aaf2a",
    8: "01a6ea4c57d733321fa84bf2dd3f3cd29ad0f28f3d65c4aaaddc34fa06b8ca39",
    9: "53d199086930966d049c0f7969552892113999e0956f9e41ee3b13f2a94fad59",
    10: "377ca0fab32a33159678b117a4a04a238cd2d07a67855bc1b35bd505b8e83057",
    11: "ef0d23eede0c2ffbeb7abc6392b50cd2da55136cfb0c1b2d37cb800aa89891e4",
    12: "e0be6bf2e00f3dac688b3927c05333fac8b9aa4f329b59b90bc315c68e407443",
    13: "79c380340d1ae65c265c7882a264888530d648e9cc74fb96e561fc6f0adbcabc",
}
for candidate, digest in pins.items():
    parent = dist if candidate == 6 else dist / f"rc{candidate}-final"
    name = f"dsh-mind-mem-plugin-0.13.0-rc.{candidate}.tgz"
    destination = parent / name
    if destination.is_file():
        assert sha256(destination.read_bytes()).hexdigest() == digest, destination
    else:
        tag = 9 if candidate in (7, 8) else candidate
        request = Request(f"{releases}v0.13.0-rc.{tag}/{name}", headers={"User-Agent": "dsh-mind-mem-evaluation"})
        with urlopen(request, timeout=120) as res:
            payload = res.read()
        assert sha256(payload).hexdigest() == digest, name
        parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(payload)
    print("Verified", destination.name, digest)
