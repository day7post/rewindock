"""Distribution contract via a separate runtime and ZIP decoder. No pip packages."""
import argparse
import datetime
import json
import random
import subprocess
import tempfile
import zipfile
from pathlib import Path
from fixtures import START, DATA, CURRENT, contents, expected, fixture, history_entry, large_fixture

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("cli", nargs="?", type=Path, default=ROOT/"dist/rewindock.mjs")
parser.add_argument("--large", action="store_true")
options = parser.parse_args()
CLI = options.cli.resolve()


def run(*args, exit_code=0):
    result = subprocess.run(["node", CLI, "--history", history, *args, "--json"],
                            capture_output=True, timeout=30, text=True, encoding="utf-8")
    assert result.returncode == exit_code, (result.returncode, result.stdout[:400], result.stderr[:200], args)
    return json.loads(result.stdout) if result.stdout else {}


def verify(path, want):
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        assert len(z.infolist()) == len(want)
        assert {p: z.read(p) for p in z.namelist()} == want


with tempfile.TemporaryDirectory(prefix="rewindock-cli-") as tmp:
    base = Path(tmp)
    history, project = fixture(base)
    original, current = contents(history), contents(project)
    root = ("--root", "/studio/orchard/")
    assert run()["folders"][0]["dir"] == root[1]
    assert not run(*root)["written"]
    assert run("--root", "/studio/orch", exit_code=1) == {}
    rng = random.Random(3377)
    # Include each equality boundary plus points that lie between saves.
    moments = [START + 1000 * j + i for i, seq in enumerate(DATA.values()) for j in range(len(seq))]
    moments += [START + rng.randint(-50, 2150) for _ in range(25)] + [START - 1]
    for n, instant in enumerate(moments):
        iso = datetime.datetime.fromtimestamp(instant / 1000, datetime.timezone.utc).isoformat(timespec="milliseconds")
        want = expected(instant)
        dest = base / f"cut-{n}.zip"
        report = run(*root, "--at", iso, "--out", dest, exit_code=0 if want else 2)
        assert report["written"] == bool(want)
        assert dest.exists() == bool(want)
        assert "/studio/" not in json.dumps(report)
        if want:
            verify(dest, want)
    for only in ["different", "changed", "missing"]:
        want = {name: v for name, v in expected().items() if
                (only == "missing" and name not in CURRENT) or
                (only == "changed" and name in CURRENT and CURRENT[name] != v) or
                (only == "different" and CURRENT.get(name) != v)}
        path = base / (only + ".zip")
        report = run(*root, "--compare", project, "--only", only, "--out", path)
        assert report["diff"] == {"same": 3, "absent": 1, "changed": 2}
        verify(path, want)
    verify_path = base / "opt-in.zip"
    run(*root, "--include-sensitive", "--out", verify_path)
    verify(verify_path, expected(private=True))
    # Every existing destination survives unchanged, including a zero-byte file.
    for i in range(8):
        dest = base / f"existing-{i}.zip"
        data = rng.randbytes(i * i)
        dest.write_bytes(data)
        run(*root, "--out", dest, exit_code=1)
        assert dest.read_bytes() == data
    for args in [
        ["--at", "2024-02-31T18:21:33.000Z"], ["--at", "2026-01-01T00:00:00"],
        ["--only", "missing"], ["--compare", project, "--only", "everything"],
        ["--out", base / "bad.js"], ["--fragments"], ["--bogus"]
    ]:
        run(*root, *args, exit_code=1)
    assert current == contents(project) and original == contents(history)
    history_entry(history, "aa01", "lost.md", [(START, b"known"), (START+1, None)])
    history_entry(history, "aa02", "tie.txt", [(START, b"left"), (START, b"right")])
    history_entry(history, "aa03", "X", [(START, b"x")])
    history_entry(history, "aa04", "x/y", [(START, b"y")])
    history_entry(history, "aa05", "bad/../wrong", [(START, b"bad")])
    (history / "aa01" / "oK73.md").write_bytes(b"orphan")
    broken = run(*root, "--out", base/"defensive.zip", exit_code=3)
    assert {i["reason"] for i in broken["excluded"]} == {"collision", "missing", "sensitive", "tie"}
    verify(base/"defensive.zip", expected())
    result = run("--fragments", "--out", base/"orphan.zip", exit_code=3)
    assert "mtime" in result["timeSource"]
    verify(base/"orphan.zip", {"aa01/oK73.md": b"orphan", "aa05/A000": b"bad"})
    assert current == contents(project)
    print(f"CLI passed | {len(moments)} cutoff checks | independent ZIP verification | no writes to inputs")
    if options.large:
        history, project, original, latest, previous, different = large_fixture(base/"large")
        before = contents(history), contents(project)
        cutoff = datetime.datetime.fromtimestamp((START+11202)/1000, datetime.timezone.utc).isoformat(timespec="milliseconds")
        for name, want, extra in [
            ("all", latest, []), ("earlier", previous, ["--at", cutoff]),
            ("delta", different, ["--compare", project, "--only", "different"])
        ]:
            dest = base/("large-" + name + ".zip")
            result = run("--root", original, "--out", dest, *extra)
            assert result["written"] and not result["warnings"] and len(result["files"]) == len(want)
            verify(dest, want)
        assert before == (contents(history), contents(project))
        print("Large CLI passed | 1,203 paths | 3,609 saves | 802 differences | 3 ZIPs")
