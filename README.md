# Rewindock · 回档

**从 VS Code 本地历史找回一整个目录。** 选定丢失修改前的时间，逐文件核对差异，把需要的版本一起导出为新 ZIP。无需账号、服务器或事先安装扩展。

[在线演示](https://day7post.github.io/rewindock/) · [下载离线单文件](https://github.com/day7post/rewindock/releases/latest/download/Rewindock.html) · [下载 VS Code 扩展](https://github.com/day7post/rewindock/releases/download/v1.0.0/rewindock-1.0.0.vsix) · [命令行版](https://github.com/day7post/rewindock/releases/latest/download/rewindock.mjs) · [English](README.en.md)

![回档示例项目。蓝色时间线选中 13 时 18 分，左侧是不同文件的恢复状态，右侧显示找回的 TypeScript 搜索代码。](docs/workspace-zh.png)

## 如果你刚丢了代码

尽量先保留一份 `History` 目录的副本。原目录已经被删除也可以尝试。**不要把找回的 ZIP 直接解压到正在使用的项目中。**

1. 下载并双击 **Rewindock.html**。它会先显示一个可操作的示例项目。点击右上角 **打开本地历史**，选择下表中的 `History` 目录。
2. 搜索旧项目名，选择和项目准确对应的目录。选择更上一级会把相邻项目也列进来。
3. 拖动蓝色时间线，或点击时间输入精确时刻。忘了文件名时，用 **查找历史内容** 搜索记得的一行代码。
4. 如果原项目仍在，点 **对比现有目录**，选择与第 2 步对应的目录。**只选差异** 会选中内容不同或当前缺失的普通文件。
5. 核对右侧差异。绿色是准备找回的内容，红色是对照内容。可用右上角的版本菜单为个别文件固定旧版。点击 **导出 ZIP**，核对清单后将压缩包解压到新目录。

| 编辑器环境 | 本地历史常见位置 |
| --- | --- |
| Windows | `%APPDATA%\Code\User\History` |
| macOS | `~/Library/Application Support/Code/User/History` |
| Linux | `~/.config/Code/User/History` |
| WSL / SSH | `~/.vscode-server/data/User/History`，先把该目录复制到本地 |

使用独立用户数据目录、便携版本或其他编辑器时，位置可能不同。工具识别 VS Code 的第 1 版 `entries.json` 格式。浏览器选择文件夹时可能显示“上传”，离线文件只从本机读取，不请求网络。

## 也可以直接在 VS Code 里用

下载 [VSIX 安装包](https://github.com/day7post/rewindock/releases/download/v1.0.0/rewindock-1.0.0.vsix)，在扩展面板的 `…` 菜单中选择 **从 VSIX 安装**。安装后右键点击文件夹，选择 **Rewindock: 从本地历史找回文件夹…**。原目录已删除时，从命令面板搜索 `Rewindock`。在受限模式下可直接使用离线 HTML。

扩展只在运行命令时启动。它可读取桌面编辑器的本地历史，也可手动选择另一份副本。VS Code 扩展和命令行版只创建新的 ZIP，遇到同名文件会停止。

## 有哪些内容能找回

- **曾经保存过的内容。** 对每个文件，选择不晚于指定时间的最后一份保存。原始字节、空文件、中文和子目录都会保留。没有保存记录的文件无法凭空重建。
- **说不出文件名的代码。** 内容搜索按字面区分大小写，检查当前目录所有时间点，每个路径显示最近一次命中，可跳到对应行。最多显示 100 项。
- **索引尚未写入的片段。** 打开导入提示中的“未归档片段”，可单独搜索并导出可识别的版本文件。文件名未知，时间取自磁盘修改时间。工具不会把它们猜配给原路径。
- **有疑点的版本。** 时间冲突、对应内容缺失、路径冲突会明确标出。可手动选择更早的可用版本，工具不会自动跳过缺失的最新版。
- **敏感内容。** `.env`、常见私钥、凭证文件及未归档片段默认不勾选。文件名规则无法识别所有秘密。分享 ZIP 或清单前请检查实际内容。

VS Code 的本地历史按文件记录，保存可能合并、过期或受设置排除。已删除的旧文件也可能出现。该工具不能找回从未写进历史的修改，也不能推断删除时刻。详见 [VS Code 本地历史说明](https://code.visualstudio.com/docs/editing/getting-started/userinterface#_local-file-history)。

## 为什么做这个工具

[VS Code #185678](https://github.com/microsoft/vscode/issues/185678) 的用户在 `git reset --hard` 后丢失多份未提交的修改，只好逐个文件恢复。Rewindock 把这项工作放到同一条时间线上，也让你在写出副本前看清楚每个文件选中了哪一版。这是独立工具，没有修改上游 VS Code。

## 进一步使用

- [命令行示例、导入限制与排错](docs/GUIDE.md)
- [测试与构建方法](docs/BUILD.md)
- [性能、精简、属性测试与不变量审计](docs/AUDIT.md)
- [下载全部发布文件和 SHA-256 校验值](https://github.com/day7post/rewindock/releases/tag/v1.0.0)

**许可**　[MIT](LICENSE)
