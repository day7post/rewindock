"""Validate packaged offline artifacts and optional SHA256SUMS.txt, without network access."""
from base64 import b64encode
from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
import json
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT/"dist"
PKG = json.loads((ROOT/"package.json").read_text(encoding="utf-8"))
assert not PKG.get("dependencies")
VERSION = PKG["version"]
APP = "Rewindock.html"
CLI = "rewindock.mjs"
VSIX = f"rewindock-{VERSION}.vsix"


class Inspector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.code = {}
        self.current = ""
        self.policy = ""
        self.ids = set()

    def handle_starttag(self, tag, attrs):
        props = dict(attrs)
        if tag == "meta" and props.get("http-equiv","").lower()=="content-security-policy":
            self.policy = props["content"]
        if tag in ["script","style"]:
            assert tag not in self.code
            self.current = tag
            self.code[tag] = ""
        assert tag not in {"iframe","form","object","embed","base"}
        for name,value in attrs:
            if name=="id":
                assert value not in self.ids
                self.ids.add(value)
            assert not name.startswith("on"),name
            if name in {"src","href","xlink:href","action","formaction","srcset"}:
                assert value.startswith(("#","data:image/svg+xml;base64,")),(tag,name)

    def handle_data(self, data):
        if self.current:
            self.code[self.current] += data

    def handle_endtag(self, tag):
        if tag == self.current:
            self.current = ""


html = (DIST/APP).read_bytes()
doc = Inspector()
doc.feed(html.decode("utf-8"))
assert len(doc.code)==2 and "unsafe-" not in doc.policy
for key in ["default-src","connect-src","form-action","frame-src","object-src","base-uri"]:
    assert f"{key} 'none'" in doc.policy
for key,value in doc.code.items():
    digest = b64encode(sha256(value.encode()).digest()).decode()
    assert f"{key}-src 'sha256-{digest}'" in doc.policy
for name in ["fetch(", "XMLHttpRequest","WebSocket(","localStorage","indexedDB","sessionStorage","sendBeacon(",".innerHTML="]:
    assert name not in doc.code["script"],name
assert (DIST/CLI).read_bytes().startswith(b"#!/usr/bin/env node")
targets = [APP, CLI]
if (DIST/VSIX).exists():
    targets.append(VSIX)
    with zipfile.ZipFile(DIST/VSIX) as z:
        assert z.testzip() is None
        assert set(z.namelist())=={
            "[Content_Types].xml","extension.vsixmanifest","extension/LICENSE.txt","extension/app.html",
            "extension/main.cjs","extension/package.json","extension/package.nls.json",
            "extension/package.nls.zh-cn.json","extension/readme.md"
        }
        assert z.read("extension/app.html")==html
        assert z.read("extension/main.cjs")== (ROOT/"dist/extension/main.cjs").read_bytes()
        pkg = json.loads(z.read("extension/package.json"))
        assert pkg["version"]==VERSION and pkg["publisher"]=="day7post"
        assert pkg["capabilities"]["untrustedWorkspaces"]["supported"] is False
        assert not pkg.get("activationEvents") and not pkg.get("dependencies")
sums = "\n".join(sha256((DIST/path).read_bytes()).hexdigest()+"  "+path for path in targets)+"\n"
if (DIST/"SHA256SUMS.txt").exists():
    assert (DIST/"SHA256SUMS.txt").read_text(encoding="ascii")==sums
print(sums, end="")
