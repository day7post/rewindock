"""Small synthetic version-1 fixtures shared by distribution tests."""
import json
from pathlib import Path
from urllib.parse import quote

START = 1_775_000_000_000
DATA = {
    "src/start.js": [b"let n = 8\n", b"let n = 4\n// blue orchard\n", b"let n = 6\n"],
    "src/纸飞机 #1.md": ["旧版\n".encode(), "图纸 🪁\n".encode(), "图纸 🪁\n\n新版".encode()],
    "tasks.json": [b'{"keep":false}', b'{"keep":true}'],
    "empty.txt": [b"seed", b""],
    "logo.bin": [bytes(range(256))],
    "notice.html": [b'<img src="https://invalid.example/file"><script>window.INJECTED=1</script>'],
    ".env.local": [b"PRIVATE_FIXTURE_ONLY"],
}
CURRENT = {"src/start.js": DATA["src/start.js"][0], "empty.txt": b"", "logo.bin": bytes(range(256)),
           "tasks.json": b'{"keep":null}', "notice.html": DATA["notice.html"][0]}


def history_entry(history: Path, key: str, relative: str, versions, root="file:///studio/orchard/"):
    folder = history / key
    folder.mkdir(exist_ok=True, parents=True)
    records = []
    for i, (when, content) in enumerate(versions):
        file_id = f"A{i:03d}" + Path(relative).suffix
        if content is not None:
            (folder / file_id).write_bytes(content)
        records.append(dict(id=file_id, timestamp=when))
    (folder / "entries.json").write_text(json.dumps(dict(
        version=1, resource=root + quote(relative, safe="/"), entries=records[::-1]
    )), encoding="utf-8")


def fixture(base: Path):
    history, project = base / "History", base / "orchard"
    for i, (path, versions) in enumerate(DATA.items()):
        history_entry(history, f"{i+160:x}", path, [(START + 1000 * j + i, data) for j, data in enumerate(versions)])
    for name, body in CURRENT.items():
        target = project / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
    return history, project


def expected(cutoff=None, private=False):
    out = {}
    for i, (path, data) in enumerate(DATA.items()):
        if path.startswith(".env") and not private:
            continue
        latest = [d for j, d in enumerate(data) if cutoff is None or START + 1000 * j + i <= cutoff]
        if latest:
            out[path] = latest[-1]
    return out


def contents(root: Path):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()}
