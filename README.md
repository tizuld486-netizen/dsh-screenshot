# dsh-composer-screenshot

A camera button in the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) composer.
Click it, drag a box over any part of your desktop, and the picture is attached to the current
Session as a normal image — right next to the text you are about to send.

![camera button in the composer](docs/composer.png)

## Features

- **📷 button in the composer row**, right end of the control row, immediately left of the model
  selector and level with the send circle — it keeps its seat when the draft grows tall.
- **Select any area** of any screen: the capture helper dims the desktop and lets you drag a
  rectangle; press `Esc` to cancel.
- **Right-click** the button to grab every display at once.
- **The image becomes a real attachment**, so the model sees it exactly like a pasted screenshot,
  and you can still type or add files before sending.
- **Slash command** `/screenshot [region|full]` for the same thing from the keyboard.
- Captures are written as PNG into `%TEMP%\dsh-screenshots\` (or `$TMPDIR/dsh-screenshots`),
  and files older than 7 days are removed automatically.

## Requirements

| Platform | Capture backend | Notes |
| --- | --- | --- |
| Windows | `capture.ps1` (PowerShell 5.1+ / `pwsh`) | Draws its own selection overlay; DPI aware, multi-monitor |
| macOS | `screencapture` | Built into macOS; selection is the system UI |
| Linux | `maim`, `gnome-screenshot`, `spectacle` or `scrot` | First one found on `PATH` wins |

Requires DeepSeek Harness **0.2.2-rc.5** or newer (`engines.dsh`).

## Install

The package lives on npm as `dsh-composer-screenshot`:

```text
plugin_manager install_bundle  target: dsh-composer-screenshot
```

Or type the name into **Plugin manager → Add plugin → Install source: npm official
registry**. Restart DeepSeek Harness afterwards — the Host half registers the
`/screenshot` command at startup. The camera button then sits in the composer
control row of every Session, just left of the model selector.

From a local clone instead:

```bash
git clone https://github.com/tizuld486-netizen/dsh-screenshot.git
```

then install that folder as a bundle (absolute path), or pin a commit:

```text
plugin_manager install_bundle  target: git+https://github.com/tizuld486-netizen/dsh-screenshot.git#<commit>
```

### Staying up to date

Every release goes out with `npm publish`, so the `latest` dist-tag always points
at the newest version and a fresh install needs no version number.

An installed copy does not upgrade itself. When the registry has a newer version,
the plugin's row in **Plugin manager** offers **Update**: that installs the exact
new version and rolls back to the previous one if the install fails. Reinstalling
the same package name is *not* an upgrade — the profile's `pnpm-lock.yaml` keeps
the version it already resolved — so use Update, or name an exact version such as
`dsh-composer-screenshot@0.1.2`.

pnpm can hold back versions published in the last few hours (`minimumReleaseAge`);
an explicit `@version` bypasses that wait.

### Marketplace index

This repository also publishes a format-1 plugin index:

```text
https://raw.githubusercontent.com/tizuld486-netizen/dsh-screenshot/main/market.json
```

Install the optional **custom plugin indexes** bundle (Settings → Plugins →
Experimental plugins), then open **Plugins → Discover → Index sources** and add
that URL. The plugin then shows up in Discover with its version history and its
install or update state.

## Usage

| Action | Result |
| --- | --- |
| Click 📷 | Dim the desktop, drag a rectangle, release | 
| `Esc` while selecting | Cancel, nothing is attached |
| Right-click 📷 | Capture every display |
| `/screenshot` | Same as clicking the button |
| `/screenshot full` | Same as right-clicking |

While a capture is in flight the button spins and ignores further clicks.

## How it works

The browser half cannot read the desktop, and the Electron shell ships no `desktopCapturer`,
so the pixels come from the Host process:

1. Client calls the Host command `/screenshot region` through the remote command channel.
2. Host runs the platform capture helper and saves a PNG.
3. Host answers with the absolute path of that PNG.
4. Client reads the bytes with `workspaceFiles.readBytes` and creates a composer draft with
   `conversation.createDrafts`, then `input.addAttachments` puts it in the input box.

Nothing leaves the machine; the helper only writes a local file.

## Security notes

- Windows runs PowerShell with `-ExecutionPolicy Bypass`, scoped to that one child process —
  it does **not** change your machine policy.
- The helper has no network code; it captures the screen, writes one PNG and exits.
- Captures live in your temp directory and are pruned after 7 days. Delete the folder any time.

## Uninstall

```text
plugin_manager remove_bundle  target: dsh-composer-screenshot
```

Then restart the app. Nothing else is touched; the temp folder can be removed by hand.

## 中文说明

在输入框底部那一行的右端加一个 📷 按钮：点一下，桌面变暗，拖动框选任意区域，图片直接进入当前会话的
输入框；右键按钮 = 整屏截取；也可以在会话里用 `/screenshot` 或 `/screenshot full`。

安装：把本仓库克隆到本地，用 `plugin_manager install_bundle` 指定这个文件夹，然后重启 DSH；
客户端部分改完刷新页面即可生效，宿主部分（命令注册）必须重启。

支持 Windows（自带 PowerShell 助手，含框选界面）、macOS（系统 `screencapture`）、Linux
（`maim` / `gnome-screenshot` / `spectacle` / `scrot` 任一）。截图落在系统临时目录的
`dsh-screenshots/` 下，7 天后自动清理。除写入本地 PNG 外没有任何网络行为。

## License

MIT © tizuld486-netizen
