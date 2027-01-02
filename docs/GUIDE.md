# Recovery guide · 使用手册

[中文首页](../README.md) · [English home](../README.en.md)

## Command line

Download [rewindock.mjs](https://github.com/day7post/rewindock/releases/latest/download/rewindock.mjs). Use Node.js 22 or later. It is a standalone program with no package installation step.

Start with an inventory. In Windows PowerShell you can use the following.

```powershell
$historyPath = Join-Path $env:APPDATA 'Code\User\History'
node ./rewindock.mjs --history $historyPath
```

Use an original path printed by that command for `--root`, including the drive if present. Listing an old name works even if the directory is gone. The following paths and dates are examples.

```powershell
node ./rewindock.mjs --history $historyPath --root "D:/work/paperboat/" --at "2026-10-14T13:18:24+08:00"
node ./rewindock.mjs --history $historyPath --root "D:/work/paperboat/" --compare "D:/work/paperboat" --only different --out restored.zip
```

On Linux, for example, list roots and preview the latest retained saves.

```sh
history_dir="$HOME/.config/Code/User/History"
node ./rewindock.mjs --history "$history_dir"
node ./rewindock.mjs --history "$history_dir" --root "/home/alex/work/paperboat/" --json
```

For macOS the common path is `"$HOME/Library/Application Support/Code/User/History"`. Use the original folder printed by the inventory even when working from a copy on another OS.

| Option | Behavior |
| --- | --- |
| `--history DIR` | Required directory containing the editor’s history buckets, or one bucket containing `entries.json`. |
| `--root PATH` | Exact original folder, including any remote authority. Matching is case-sensitive after drive-letter normalization. |
| `--at TIME` | ISO 8601 with seconds, optional milliseconds and an explicit `Z` or offset. A save exactly at this instant counts. Default is latest. |
| `--compare DIR` | Use an explicitly supplied current folder. Match relative paths and compare raw bytes. |
| `--only different` | Include modified and missing paths. Requires `--compare`. Use `changed` for modified paths only or `missing` for absent paths only. |
| `--include-sensitive` | Opt into regular files with sensitive-looking names. Review the list without `--out` first. |
| `--fragments` | Separate mode for recognizable unindexed payloads. This is explicit consent to include them. Times are storage mtimes. No `--root`, `--compare` or `--only`. |
| `--out NEW.zip` | Create a new file. Existing targets are refused. Without this option the CLI only reports the plan. |
| `--json` | Machine-readable summary. Inventory includes original paths. Recovery file lists contain relative paths, sizes and timestamps. |

Exit code **0** indicates success, **1** indicates an invalid option or I/O failure, **2** indicates no eligible files, and **3** indicates warnings or incomplete history. A ZIP can be written with code 3. Check `written` and `warnings` in the JSON result. Import warnings cover the entire supplied directory.

## Which save was chosen?

For an original file with available saves at 10:00 and 10:20 and a missing payload listed at 10:10, a cutoff of 10:15 leaves that path unavailable. You can explicitly pin 10:00 in the UI. It will remain pinned at 10:20 but is released if you move before 10:00. The ZIP stores file bytes and relative paths. Its standard DOS timestamps have two-second precision. Use the standalone HTML’s **Save file list** or CLI JSON for exact UTC milliseconds.

In the UI, **Select differences** saves the current choice of paths. Re-run it after changing the time or the comparison directory. Filtering the list does not clear hidden selections. Inspect the export review before saving. Switching the original folder resets pins, selection and comparison.

## Troubleshooting · 排错

| Symptom | What to check |
| --- | --- |
| 找不到项目 / Missing project | Select the editor’s `History` directory, including all its bucket folders. Check other user data locations or the remote machine. Current project files alone do not contain the history. |
| 最新保存没出现 / Recent saves missing | Local History can merge writes and delay its index flush. Preserve a copy and inspect **Unlinked fragments**. Reopen a fresh copy after the editor writes its index. |
| 只有散落的版本 / Unlinked files | The tool recognizes four-character editor payload names inside history buckets. It cannot recover an unknown original filename from a hash. Search literal text, then inspect individual files. Copying can alter modification times. |
| 路径冲突 / Collision | Case differences, normalized Unicode aliases and a file standing in for a folder are blocked. Select a more specific folder when possible. |
| 时间冲突 / Same timestamp | An ambiguous save is unavailable. Use an earlier unambiguous version. |
| 预览不可用 / No preview | Binary, non-UTF-8 and large content can still be exported if within the archive limits. No code from the project is executed in the preview. |
| 导出失败 / Export failed | Use a stable copy, a writable destination and a new ZIP name. If interrupted during disk I/O a partial new file may remain. Use another name and verify the new archive. |
| 目录对比全是缺失 / Everything looks missing | Select the same logical level on both sides. Comparison is an observation of the directory you selected. Reopen it after external edits. |

## Limits

- Indexed `file://` and `vscode-remote://` resources only. Web editor databases, Git objects, crash backups, editor undo buffers and files outside the selected history are outside the reader.
- A listing can be up to 4 MiB. The index accepts up to 1,000,000 recorded versions. These are protective ceilings. Actual capacity depends on available memory.
- A preview or text search considers UTF-8 content up to 256 KiB, 5,000 lines and 8,192 code units per line. The first 100 matching paths are shown. The search is case-sensitive, literal and independent of the time cursor.
- At most 128 MiB per output file, 512 MiB of payloads per ZIP and 65,534 files. The archive is assembled in memory using ZIP32 STORE. No decompression tools or codecs are loaded. Choose a smaller folder for larger recoveries.
- Portable output names are limited to 255 UTF-8 bytes per component, 4,096 bytes per path and 128 components. Control characters, path separators in components, traversal, drive prefixes, device names and VCS administration directories are refused.
- The filename filter is a convenience. Known names such as Docker config, Google Cloud config, Cargo credentials, Terraform state/variable/plan files and auth.json are also excluded by default; compatibility-normalized spellings are checked. Credentials embedded in ordinary source files are not automatically recognized. Recovery archives are unencrypted. The editor's own history may already contain ambiguous associations. See [VS Code #334832](https://github.com/microsoft/vscode/issues/334832).
