"""Run only in a newly created editor profile. Requires a desktop VS Code binary and Git."""
import argparse
import datetime
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

REPO = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument("executable", type=Path, help="Desktop binary, e.g. the installation's Code.exe")
parser.add_argument("--vsix", type=Path, help="Test this VSIX installed in a separate extensions directory")
args = parser.parse_args()
assert args.executable.is_file()
env = os.environ.copy()
for name in ["ELECTRON_RUN_AS_NODE", "VSCODE_IPC_HOOK_CLI", "REWINDOCK_TEST_SIGNAL",
             "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR"]:
    env.pop(name, None)
env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull)
opts = {}
if os.name == "nt":
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    opts = {"startupinfo": startup, "creationflags": subprocess.CREATE_NO_WINDOW}


def run(*words, cwd=None, timeout=60):
    res = subprocess.run(list(words), cwd=cwd, timeout=timeout, env=env, capture_output=True, **opts)
    if res.returncode:
        raise RuntimeError((res.stdout+res.stderr).decode("utf-8", errors="replace")[-1200:])
    return res.stdout


with tempfile.TemporaryDirectory(prefix="editor-", dir=REPO/"dist") as temp:
    lab = Path(temp).resolve()
    profile, project, baseline = lab/"profile", lab/"project", lab/"baseline"
    extensions = lab/"extensions"
    for directory in [extensions, project/"src", profile/"User", baseline]:
        directory.mkdir(parents=True)
    (profile/"User/settings.json").write_text(json.dumps({
        "workbench.startupEditor": "none", "workbench.localHistory.enabled": True,
        "workbench.localHistory.mergeWindow": 0, "files.eol": "\n",
        "telemetry.telemetryLevel": "off", "update.mode": "none",
        "extensions.autoCheckUpdates": False, "git.enabled": False,
        "security.workspace.trust.enabled": False
    }), encoding="utf-8")
    (project/"test-only.txt").write_text("rewindock-isolated-test",encoding="utf-8")
    names = ["index.js","src/中文 #1.md","settings.json","empty.txt"]
    for name in names:
        (project/name).write_bytes(b"initial")
    git = ["git","-C",project, "-c","core.autocrlf=false"]
    run(*git,"init","-b","main")
    run(*git,"add",".")
    run(*git,"-c","user.name=Fixture","-c","user.email=test@example.invalid",
        "commit","-m","Test-only baseline")
    # The second directory has the same contents as a fresh checkout. No reset,
    # checkout or other destructive Git operation occurs in the original folder.
    with zipfile.ZipFile(io.BytesIO(run(*git,"archive","--format=zip","HEAD"))) as tree:
        for name in names:
            dest=baseline/name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(tree.read(name))
    user_args = ["--user-data-dir="+str(profile),"--extensions-dir="+str(extensions)]
    dev = REPO/"dist/extension"
    if args.vsix:
        code_cli = shutil.which("code.cmd" if os.name == "nt" else "code")
        assert code_cli, "Add the VS Code CLI to PATH to test the installed package."
        run(code_cli,*user_args,"--install-extension",args.vsix.resolve(),"--disable-telemetry")
        dev=lab/"driver"
        dev.mkdir()
        (dev/"package.json").write_text(json.dumps({
            "name":"rewindock-driver", "publisher":"local", "version":"0.0.1", "engines":{"vscode":"^1.85.0"}
        }), encoding="utf-8")
    for test in ["capture", "smoke"]:
        print("Running",test,"in a temporary application profile",flush=True)
        run(args.executable,*user_args,"--extensionDevelopmentPath="+str(dev),
            "--extensionTestsPath="+str(REPO/"test/editor"/(test+".cjs")),
            "--disable-updates","--disable-telemetry","--disable-gpu","--skip-welcome",
            "--skip-release-notes","--disable-workspace-trust","--new-window",project,timeout=410)
    history=profile/"User/History"
    indexes=[json.loads(f.read_text(encoding="utf-8")) for f in history.glob("*/entries.json")]
    assert len(indexes)==4
    assert all(len(i["entries"])==3 for i in indexes)
    known = {name: (project/name).read_bytes() for name in names}
    assert known["empty.txt"]==b""
    assert all(data.decode().startswith("saved-3-") for data in known.values() if data)
    # Prove the real ZIP carries all changed bytes, including the empty file.
    cli = ["node",REPO/"dist/rewindock.mjs","--history",history,"--root",project,
           "--compare",baseline,"--only","different","--json"]
    result=lab/"saved.zip"
    report=json.loads(run(*cli,"--out", result))
    assert report["diff"]=={"changed":4},report
    with zipfile.ZipFile(result) as saved:
        assert saved.testzip() is None
        assert {name:saved.read(name) for name in saved.namelist()}==known
    times=sorted(entry["timestamp"] for index in indexes for entry in index["entries"])
    for i,ms in enumerate(times):
        cutoff=datetime.datetime.fromtimestamp(ms/1000,datetime.timezone.utc).isoformat(timespec="milliseconds")
        target=lab/("step-%02d.zip"%i)
        report=json.loads(run(*cli,"--out",target,"--at",cutoff))
        assert all(datetime.datetime.fromisoformat(item["saved"].replace("Z","+00:00")) <=
                   datetime.datetime.fromisoformat(cutoff) for item in report["files"])
        with zipfile.ZipFile(target) as z:
            assert z.testzip() is None
            assert len(z.namelist())==i//3+1
            for j in range(i//3+1):
                version=min(3,i+1-j*3)
                expected="" if j==3 and version==3 else f"saved-{version}-{names[j]} 🪁"
                assert z.read(names[j])==expected.encode("utf-8")
    assert all((baseline/name).read_bytes()==b"initial" for name in names)
    assert all((project/name).read_bytes()==known[name] for name in names)
    print("PASS | real editor saves · 4 files · 12 exact boundaries · both input folders unchanged")
