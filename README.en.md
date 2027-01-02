# Rewindock

**Recover a folder from VS Code Local History.** Choose a time before a bad reset, inspect individual saves and export a new ZIP. Works offline even if the extension was never installed on the affected machine.

[Live Demo](https://day7post.github.io/rewindock/) · [Download the standalone HTML](https://github.com/day7post/rewindock/releases/latest/download/Rewindock.html) · [VS Code extension](https://github.com/day7post/rewindock/releases/download/v1.0.0/rewindock-1.0.0.vsix) · [Node CLI](https://github.com/day7post/rewindock/releases/latest/download/rewindock.mjs) · [简体中文](README.md)

![Rewindock showing a per-file restore point and the changes to a TypeScript file in the built-in sample project.](docs/workspace-en.png)

## Recover your work

1. If possible, preserve a copy of the affected editor’s `History` folder. Open **Rewindock.html** in a desktop browser. The initial sample project is interactive.
2. Click **Open History** and select `History` itself. Choose the narrowest original project folder in the list. It can be a directory that no longer exists.
3. Drag the activity plot or click the date to enter an exact time. **Find in saves** locates a remembered line of code across all times in the folder. It shows the newest matching revision per path.
4. If a checkout still exists, use **Compare folder** and pick that checkout. **Select differences** selects modified and currently missing regular files. Green lines are the recovered contents. Red lines are the comparison.
5. Use the file’s history menu to pin individual older saves. Review **Export ZIP**, then extract into a fresh folder and inspect the result.

| Environment | Typical history location |
| --- | --- |
| Windows | `%APPDATA%\Code\User\History` |
| macOS | `~/Library/Application Support/Code/User/History` |
| Linux | `~/.config/Code/User/History` |
| WSL / SSH | `~/.vscode-server/data/User/History` on the remote host. Copy it locally first. |

For a custom editor profile or other compatible editor, locate its own `User/History` folder. The reader supports VS Code’s version 1 `entries.json` format.

## In VS Code

Install the VSIX using **Extensions → … → Install from VSIX…**. Right-click a directory or open the Command Palette and run **Rewindock: Recover Folder from Local History…**. The extension activates on the command and reads local desktop history. For an untrusted workspace, use the standalone HTML.

## Recovery boundaries

- Each path contributes its last save at or before the chosen instant. [VS Code may merge or expire saves](https://code.visualstudio.com/docs/editing/getting-started/userinterface#_local-file-history). Deleted files may reappear. Unsaved work and deletion times cannot be inferred.
- Missing payloads, ties and output path conflicts are visible. Earlier usable saves require an explicit choice. Unlinked fragments are separate, under neutral names, with filesystem modification times.
- The HTML has no remote services, analytics or storage database. The extension and CLI use exclusive creation for a new ZIP. Files with commonly sensitive names are deselected by default. Review everything before sharing.
- Comparisons and exports preserve raw bytes. Text previews and literal search are limited to eligible UTF-8 files. Binary and empty files can still be recovered.

Inspired by [microsoft/vscode#185678](https://github.com/microsoft/vscode/issues/185678), in which uncommitted changes had to be recovered one file at a time. Rewindock is an independent project.

[CLI and limits](docs/GUIDE.md) · [Build and tests](docs/BUILD.md) · [Engineering audit](docs/AUDIT.md) · [Release and checksums](https://github.com/day7post/rewindock/releases/tag/v1.0.0) · [MIT](LICENSE)
