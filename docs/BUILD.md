# Build and verify · 构建与验证

[中文首页](../README.md) · [English home](../README.en.md) · [Audit results](AUDIT.md)

运行已发布的 HTML 或安装 VSIX 均无需 npm。本页用于复现构建、测试和核对发布包。测试只使用生成的样本和隔离的编辑器配置，不读取日常项目的本地历史。

## Source checkout

Use a clean checkout and Node.js 22 or later. The reference build used Node 24.22.1, npm 11.19.1, esbuild 0.28.2, Git 2.54 and Python 3.14.10 on Windows x64. Run these commands from the repository root.

```sh
git clone https://github.com/day7post/rewindock.git
cd rewindock
npm ci --ignore-scripts
npm run verify
npm ls --omit=dev --depth=0
node scripts/footprint.mjs
```

`npm run verify` runs the Node property tests, builds the three distribution targets and checks the benchmark against two independent reference queries. Run the steps separately with `npm test`, `npm run build` and `npm run bench`. The last command prints JSON. For JSON without npm’s script banner, use `node scripts/bench.mjs`.

For the exact original 1.0.0 checkout, use `git switch --detach v1.0.0` before installing dependencies and use Node 24.22.1 for its tests. The test reader at that tag imported `zlib.crc32`, which is unavailable on Node 22.0.0. The current test reader gets the independent checksum from the gzip trailer on both versions. The shipped CLI runs on Node 22.0.0.

| Output | Use |
| --- | --- |
| `dist/Rewindock.html` | Open directly in a desktop browser. The script, CSS, icons and example are embedded. |
| `dist/rewindock.mjs` | Run `node dist/rewindock.mjs --help`. |
| `dist/extension` | Desktop extension for a development host or VSIX packaging. Its webview uses a byte-for-byte copy of the HTML. |

The only direct development dependency is the bundler. A fresh install needs the platform-specific optional esbuild binary. The built app, CLI and extension have no npm runtime dependencies. Tests also create isolated fixtures in ignored directories under `dist`. Publish only the named outputs.

## Package the extension

Use the VS Code packaging tool from inside `dist/extension`. These are the PowerShell commands for version 1.0.0. The environment variables fix the packaging timestamp and timezone.

```powershell
$env:SOURCE_DATE_EPOCH = '1798588800'
$env:TZ = 'UTC'
Push-Location dist/extension
npm exec --yes --package=@vscode/vsce@4.1.1 -- vsce package --no-dependencies --out ../rewindock-1.0.0.vsix
Pop-Location
```

Equivalent POSIX shell commands follow.

```sh
(
  cd dist/extension
  TZ=UTC SOURCE_DATE_EPOCH=1798588800 npm exec --yes --package=@vscode/vsce@4.1.1 -- vsce package --no-dependencies --out ../rewindock-1.0.0.vsix
)
```

Two builds with the reference toolchain produced identical SHA-256 values for all three artifacts. Toolchains, file modes and packaging dependencies can differ across systems. Compare the hashes before assuming two packages are identical.

## Check release files and CLI behavior

Python’s standard library supplies the independent ZIP reader. Run with assertions enabled, after building.

```sh
python test/cli.py
python test/release.py
```

The CLI test generates a history tree and a comparison tree. It checks exact archive members, byte contents, timestamps selected for each cutoff, filtering, warning codes and original directory contents. The release test checks the offline policy and resource references, recalculates script and style hashes, checks the VSIX allowlist and embedded files when present, and prints the expected `SHA256SUMS.txt`.

To check downloaded assets against your build, put all four release files in a separate folder and pass that folder to `python test/release.py path/to/downloads`. This also verifies an existing checksums file. To check the CLI you downloaded, use `python test/cli.py path/to/downloads/rewindock.mjs`. To verify just the downloads on a system with GNU coreutils, run `sha256sum -c SHA256SUMS.txt` from the download folder. Checksums can detect changes relative to the supplied list. Get the list from a trusted copy of the [release](https://github.com/day7post/rewindock/releases/tag/v1.0.0).

## Browser checks

Use a separate Python environment. The reference runs used Playwright 1.65.2. Browser installation requires a connection. The tests run the app from `file:` in an offline context and record outgoing request attempts.

```sh
python -m pip install playwright==1.65.2
python -m playwright install chromium firefox webkit
python test/browser.py --browser chromium
python test/browser.py --browser firefox
python test/browser.py --browser webkit
```

To use an installed Microsoft Edge, run `python test/browser.py --browser msedge`. Add `--html path/to/Rewindock.html` to test a specific download. The browser test validates both language controls, light and dark layouts, the save picker, sensitive file confirmation, changed and missing files, content search, broken indexes and recovered ZIP bytes.

## Check a large folder

Both distribution tests accept `--large`. Each generates 1,203 paths and 3,609 saves with nested Unicode names, binary data, empty files and an independent comparison directory. The browser test filters to one result, checks that hidden selections survived, jumps to a matching save on page 13, then exports only the 802 changed or missing paths. Both tests check three additional ZIPs and verify that input bytes stayed unchanged.

```sh
python test/cli.py --large
python test/browser.py --browser msedge --large
```

## Real editor integration

Use a desktop installation of VS Code with its `code` CLI available on PATH, Git and a graphical session. Supply the desktop executable itself. Replace the example path if needed.

```powershell
python test/editor/verify.py "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" --vsix dist/rewindock-1.0.0.vsix
```

The test installs the VSIX in a new extensions directory, generates a temporary repository, exports a clean baseline using `git archive` and writes three versions of four files through VS Code. It waits for the editor’s own Local History index flush, which can take around five minutes. A second launch checks command activation. The CLI then reads the actual history, verifies the latest content and walks every save boundary. No reset occurs. The test uses an isolated user-data directory with telemetry, workspace trust prompts and update checks disabled for that profile. Omitting `--vsix` tests the unpacked development extension.

## Compare the first complete build

Run from the release checkout with its dependencies installed. This creates an additional worktree at the first complete three-target implementation. The same measurement script reads both checkouts, using their respective working directories.

```sh
node scripts/footprint.mjs
git worktree add --detach ../rewindock-first 8fe144b
cd ../rewindock-first
npm ci --ignore-scripts
npm run build
node ../rewindock/scripts/footprint.mjs
```

The measurement rules and limitations are in [the engineering audit](AUDIT.md).
