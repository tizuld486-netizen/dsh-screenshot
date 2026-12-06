# dsh-composer-screenshot — details

## Where the button lives

The Client half registers into the slot `conversation.input.overlay` (a `list` slot declared by
`@deepseek-ai/dsh-client-ui-conversation`, anchored on the composer card's top edge) and paints a
single 26×26 camera button in its top-right corner. The button is `position: absolute; top: 6px;
right: 8px` inside that zero-height anchor, so it never changes the composer's height and never
competes with the attachment rail for layout.

## Round trip

```
click ──▶ ctx.remote.commands.execute(sessionId, '/screenshot region', [])
              │
              ▼  Host
        capture() ──▶ platform helper ──▶ %TEMP%/dsh-screenshots/shot-<ms>.png
              │
              ▼  command result: { kind: 'success', text: '<absolute png path>' }
client ──▶ ctx.remote.workspaceFiles.readBytes(sessionId, path, {})
       ──▶ new File([bytes], 'shot-….png', { type: 'image/png' })
       ──▶ conversation.createDrafts(sessionId, [file], true)
       ──▶ input.addAttachments(ids)   // and input.focus()
```

Cancelling is a normal outcome: the helper exits with code `3` (Windows) or writes no file
(macOS/Linux), the Host answers `Screenshot cancelled.`, and the Client shows an info notice
instead of an error. The button re-enables either way, because the busy flag is cleared in
`.finally()`.

## Platform helpers

- **Windows** — `capture.ps1`. `SetProcessDPIAware()` keeps the selection overlay in physical
  pixels; `SystemInformation.VirtualScreen` covers every monitor; the dimmed overlay is a
  borderless `Form` subclassed in C# so `DoubleBuffered` can be set (it is a protected member and
  cannot be assigned from PowerShell directly). The full screen is grabbed first, then cropped to
  the dragged rectangle and saved as PNG.
- **macOS** — `screencapture -i -x <file>` (interactive selection) or `-x <file>` for every
  display.
- **Linux** — first available of `maim -s`, `gnome-screenshot -a`, `spectacle -r -b -n -o`,
  `scrot -s`.

Every helper is spawned with `windowsHide: true`, a five-minute timeout and the invocation's
`AbortSignal`; aborting kills the child, which also closes an open selection overlay.

## Failure modes worth knowing

| Symptom | Cause |
| --- | --- |
| Button missing | Client half not loaded — check the app was restarted after install, and that the profile lists the bundle |
| `cannot get property "remote.commands" without inject` | A Client plugin that calls a dotted remote namespace must list every level in `inject` |
| `找不到属性"DoubleBuffered"` / selection never appears | The overlay form crashed on creation — `DoubleBuffered` must be set inside a C# subclass |
| `Aborted` / nothing inserted | The command was cancelled, or `addAttachments` returned `false` because the composer was busy |
| Old captures piling up | Pruning runs on every capture and drops PNGs older than 7 days |

## Files

| Path | Role |
| --- | --- |
| `index.js` | Host half: `/screenshot` command, capture orchestration, temp-file pruning |
| `client.js` | Client half: slot registration, the button, the attachment round trip |
| `capture.ps1` | Windows capture + selection overlay |
| `cordis.patch.yml` | Bundle descriptor inserted into the profile's plugin graph |
| `locale/*.json` | Plugin-list metadata (title/description/detail) |
