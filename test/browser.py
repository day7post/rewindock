"""Offline browser release checks. Run after npm run build with Python Playwright."""
from pathlib import Path
import argparse
import datetime
import json
import tempfile
import zipfile

from playwright.sync_api import sync_playwright, expect
from fixtures import DATA, START, contents, expected, fixture, history_entry, large_fixture

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("--browser", choices=["msedge", "chromium", "firefox", "webkit"], default="chromium")
parser.add_argument("--html", type=Path, default=ROOT/"dist/Rewindock.html")
parser.add_argument("--large", action="store_true")
args = parser.parse_args()


def open_dir(path, trigger):
    page.click(trigger)
    with page.expect_file_chooser() as chooser:
        page.click("#modalFoot .accent")
    # Some integrations send cancel before a populated change. It must never
    # consume the real selection, regardless of how many times it is repeated.
    for _ in range(len(list(path.iterdir())) % 4):
        chooser.value.element.dispatch_event("cancel")
    chooser.value.set_files(path)


def load(history):
    open_dir(history, "#open")
    page.locator(".chooseItem").first.click()
    expect(page.locator("#demoMark")).to_be_hidden()


def download_zip(want, private=False):
    page.click("#export")
    if len(want) > 150:
        expect(page.locator(".summaryList .line")).to_have_count(150)
        page.click(".summaryList .textLink")
        expect(page.locator(".summaryList .line")).to_have_count(min(300, len(want)))
    if private:
        expect(page.locator("#modalFoot .accent")).to_be_disabled()
        page.check("#modalBody input[type=checkbox]")
    with page.expect_download() as download:
        page.click("#modalFoot .accent")
    with zipfile.ZipFile(download.value.path()) as zip_file:
        assert zip_file.testzip() is None
        assert {name: zip_file.read(name) for name in zip_file.namelist()} == want
        assert len(want) == len(zip_file.namelist())


def search(text, include=False):
    page.click("#searchSaves")
    page.fill("#modalBody input:not([type=checkbox])", text)
    if include:
        page.check("#modalBody input[type=checkbox]")
    page.click("#modalFoot .accent")
    expect(page.locator("#modalBody progress")).to_be_hidden()


def exercise(history, project):
    print("Testing", args.browser, browser.version, flush=True)
    page.goto(args.html.resolve().as_uri() + "#en")
    expect(page.locator(".file")).to_have_count(11)
    expect(page.locator("#exportCount")).to_have_text("10")
    expect(page.locator("#different")).to_be_enabled()
    page.click("#different")
    expect(page.locator("#exportCount")).to_have_text("9")
    page.click("#lang")
    expect(page.locator("#export")).to_contain_text("导出 ZIP")
    page.click("#lang")
    # Same controls must fit at phone, split-editor, and desktop widths.
    for scheme in ["dark", "light"]:
        page.emulate_media(color_scheme=scheme)
        for width in [320, 360, 390, 480, 639, 650, 720, 795, 798, 840, 862, 970, 1080, 1440]:
            page.set_viewport_size(dict(width=width, height=850))
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), (width,scheme)
            for selector in [".top", ".timelineHeader", ".views", ".filterRow", ".editorTitle"]:
                assert page.locator(selector).evaluate("e => e.scrollWidth <= e.clientWidth+2"), (width,scheme,selector)
        assert page.locator("html").evaluate("e=>e.classList.contains('night')") == (scheme == "dark")
    page.set_viewport_size(dict(width=1320,height=940))
    load(history)
    expect(page.locator(".file")).to_have_count(len(DATA))
    expect(page.locator("#exportCount")).to_have_text("6")
    expect(page.locator(".codeRow.del")).to_contain_text("seed")
    page.click("#source")
    expect(page.locator("#code")).to_contain_text("0 B")
    page.click('button[title="notice.html"]')
    expect(page.locator("#code")).to_contain_text("window.INJECTED=1")
    assert not page.locator("#code img,#code script").count()
    assert page.evaluate("typeof window.INJECTED") == "undefined"
    page.click('button[title="logo.bin"]')
    expect(page.locator("#code")).to_contain_text("Binary")
    page.click('button[title=".env.local"]')
    assert "PRIVATE_FIXTURE_ONLY" not in page.locator("#code").inner_text()
    download_zip(expected())
    page.check('.file input[aria-label=".env.local"]')
    download_zip(expected(private=True),private=True)
    page.uncheck('.file input[aria-label=".env.local"]')
    open_dir(project,"#compare")
    expect(page.locator(".tag.same")).to_have_count(3)
    expect(page.locator(".tag.absent")).to_have_count(1)
    expect(page.locator(".tag.changed")).to_have_count(2)
    page.click("#different")
    expect(page.locator("#exportCount")).to_have_text("3")
    download_zip({k: expected()[k] for k in ["src/start.js","src/纸飞机 #1.md","tasks.json"]})
    page.click("#all")
    page.select_option("#filter","absent")
    expect(page.locator(".file")).to_have_count(1)
    page.select_option("#filter","all")
    page.fill("#query","start.js")
    expect(page.locator(".file")).to_have_count(1)
    page.fill("#query","")
    page.click('button[title="src/start.js"]')
    # Pin every eligible version including the frontier, then jump both ways.
    for version in [0,1,2]:
        page.select_option("#revision",str(version))
        expect(page.locator(".revisions")).to_have_class("line revisions push pinned")
        want = expected()
        want["src/start.js"] = DATA["src/start.js"][version]
        download_zip(want)
        page.click("#resetPins")
    search("blue orchard")
    page.locator("#modalBody .chooseItem").first.click()
    expect(page.locator(".codeRow.found")).to_contain_text("blue orchard")
    assert page.locator("#fileTitle").inner_text() == "src/start.js"
    download_zip(expected(START+1000))
    search("PRIVATE_FIXTURE_ONLY")
    assert not page.locator("#modalBody .chooseItem").count()
    page.click("#dismiss")
    search("PRIVATE_FIXTURE_ONLY",True)
    page.locator("#modalBody .chooseItem").first.click()
    expect(page.locator(".codeRow.found")).to_contain_text("PRIVATE_FIXTURE_ONLY")
    assert not page.locator('.file input[aria-label=".env.local"]').is_checked()
    page.click("#latest")
    # Arbitrary transitions across adjacent, exact, future and earlier cutoffs.
    for key, when in [("Home", START),("ArrowRight", START+1),("End", START+2001),("ArrowLeft",START+2000)]:
        page.locator("#scrub").press(key)
        expect(page.locator("#exportCount")).to_have_text(str(len(expected(when))))
        download_zip(expected(when))
    for when in [START-1,START+5,START+1005,START+2000,START+120000]:
        page.click("#instant")
        page.check("#modalBody input[type=checkbox]")
        value = datetime.datetime.fromtimestamp(when/1000, datetime.timezone.utc).isoformat(timespec="milliseconds")[:23]
        page.locator('#modalBody input[type="datetime-local"]').fill(value)
        page.click("#modalFoot .accent")
        expect(page.locator("#exportCount")).to_have_text(str(len(expected(when))))
        if when < START:
            expect(page.locator("#export")).to_be_disabled()
        else:
            download_zip(expected(when))
    page.click("#export")
    with page.expect_download() as report:
        page.click("#modalFoot .plain")
    data = report.value.path().read_text("utf-8")
    assert len(json.loads(data)["files"]) == 6 and "/studio/" not in data and "blue orchard" not in data
    page.click("#dismiss")
    page.click("#clear")
    page.click("#modalFoot .primary")
    expect(page.locator("#desk")).to_be_hidden()
    for name in ["/studio/orchard","PRIVATE_FIXTURE_ONLY","blue orchard","src/纸飞机"]:
        assert name not in page.locator("body").evaluate("e=>e.cloneNode(true).innerText || ''")
        assert name not in page.locator("main").evaluate("e=>e.outerHTML")
    assert not page.context.cookies()


def partial(history):
    history_entry(history,"d019","broken.txt",[(START,b"safe"),(START+5000,None)])
    history_entry(history,"d020","tie.txt",[(START,b"left"),(START,b"right")])
    (history/"d019"/"Xy77.txt").write_bytes(b"remember me")
    load(history)
    expect(page.locator(".tag.missing")).to_have_count(1)
    expect(page.locator(".tag.tie")).to_have_count(1)
    page.click('button[title="broken.txt"]')
    expect(page.locator("#code")).to_contain_text("missing file")
    page.select_option("#revision","0")
    expect(page.locator("#code")).to_contain_text("safe")
    download_zip(dict(expected(),**{"broken.txt":b"safe"}))
    page.click("#warnings")
    page.click("#modalFoot .accent")
    expect(page.locator("#export")).to_be_disabled()
    search("remember me",True)
    page.locator("#modalBody .chooseItem").first.click()
    page.check('.file input[type=checkbox]')
    download_zip({"d019/Xy77.txt":b"remember me"},private=True)


def large_tree(base):
    history, project, root, latest, previous, different = large_fixture(base)
    before = contents(history), contents(project)
    page.set_default_timeout(90000)
    expect.set_options(timeout=90000)
    open_dir(history, "#open")
    page.get_by_text(root, exact=True).click()
    expect(page.locator("#exportCount")).to_have_text(str(len(latest)))
    expect(page.locator(".file")).to_have_count(100)
    page.click("#pageNext")
    page.click("#pageNext")
    page.fill("#query", "1202")
    expect(page.locator(".file")).to_have_count(1)
    download_zip(latest)
    page.fill("#query", "")
    search("LATE_MATCH_7216")
    page.locator("#modalBody .chooseItem").click()
    expect(page.locator(".codeRow.found")).to_contain_text("LATE_MATCH_7216")
    expect(page.locator("#pageNext")).to_be_disabled()
    expect(page.locator(".file")).to_have_count(3)
    download_zip(previous)
    page.click("#latest")
    open_dir(project, "#compare")
    expect(page.locator("#different")).to_be_enabled()
    page.click("#different")
    expect(page.locator("#exportCount")).to_have_text(str(len(different)))
    download_zip(different)
    assert before == (contents(history), contents(project))
    print("Large browser passed | 13 pages | 1,203 paths | 802 differences | 3 extra ZIPs")


with tempfile.TemporaryDirectory(prefix="rewindock-web-") as tmp, sync_playwright() as pw:
    history, project = fixture(Path(tmp))
    before = contents(history), contents(project)
    if args.browser == "msedge":
        browser = pw.chromium.launch(channel="msedge", args=["--disable-background-networking"])
    else:
        browser = getattr(pw,args.browser).launch()
    try:
        page = browser.new_page(locale="en-US", timezone_id="UTC", offline=True, accept_downloads=True)
        page.set_default_timeout(8500)
        errors, external = [], []
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.on("console",lambda msg: errors.append(msg.text[:300]) if msg.type=="error" else None)
        page.on("request",lambda r: external.append(r.url) if r.url.startswith(("http:","https:")) else None)
        exercise(history,project)
        assert before == (contents(history),contents(project))
        partial(history)
        assert not errors and not external, (errors,external)
        print("Passed | 28 layouts | 17 ZIPs | exact file bytes | zero HTTP(S) requests")
        if args.large:
            large_tree(Path(tmp)/"large")
            assert not errors and not external, (errors,external)
    finally:
        browser.close()
