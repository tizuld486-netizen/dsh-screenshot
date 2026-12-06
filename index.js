/**
 * Host half of the screenshot bundle.
 *
 * It owns the only part of the feature a browser cannot do: grabbing pixels of
 * the real desktop. The Client half asks for a capture through the `/screenshot`
 * command and receives the absolute path of the saved PNG, which it then turns
 * into a composer attachment.
 *
 * `/screenshot [region|full]`
 *
 * @module dsh-screenshot
 */

import { spawn } from 'node:child_process'
import { mkdir, readdir, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** Plugin name used by the cordis patch descriptor. */
export const name = 'screenshot'

/** The command registry is the only host service this plugin needs. */
export const inject = ['commands']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MODES = new Set(['region', 'full'])
const SHOT_DIR = path.join(tmpdir(), 'dsh-screenshots')
const KEEP_MS = 7 * 24 * 60 * 60 * 1000
const CAPTURE_TIMEOUT_MS = 5 * 60 * 1000

/**
 * Delete captures nothing is likely to reference any more.
 * @returns once the stale files are gone; failures stay silent.
 */
async function pruneCaptures() {
  try {
    const now = Date.now()
    for (const entry of await readdir(SHOT_DIR)) {
      if (!entry.endsWith('.png')) continue
      const file = path.join(SHOT_DIR, entry)
      const info = await stat(file).catch(() => undefined)
      if (info !== undefined && now - info.mtimeMs > KEEP_MS) await unlink(file).catch(() => {})
    }
  } catch {
    // A missing capture directory simply means nothing to prune.
  }
}

/**
 * Run one helper process and collect its output.
 * @param executable - helper executable.
 * @param args - helper arguments.
 * @param signal - aborts the capture, which also closes any selection overlay.
 * @returns stdout, stderr and the exit code of the helper.
 */
function runHelper(executable, args, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Screenshot timed out after 5 minutes'))
    }, CAPTURE_TIMEOUT_MS)
    const onAbort = () => { child.kill() }
    signal.addEventListener('abort', onAbort, { once: true })

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', (error) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      resolve({ stdout, stderr, code })
    })
  })
}

/**
 * Pick the last JSON object the Windows helper printed.
 * @param stdout - helper output.
 * @returns the parsed verdict, or undefined when the helper printed none.
 */
function readVerdict(stdout) {
  const lines = stdout.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith('{'))
  const last = lines.at(-1)
  if (last === undefined) return undefined
  try {
    return JSON.parse(last)
  } catch {
    return undefined
  }
}

/**
 * Command-line tools are judged by the file they leave behind: a cancelled
 * selection exits non-zero without writing one.
 * @param file - destination path.
 * @returns true when the PNG exists and holds bytes.
 */
async function wroteCapture(file) {
  const info = await stat(file).catch(() => undefined)
  return info !== undefined && info.size > 0
}

/**
 * Capture with the Windows PowerShell helper that draws its own selection UI.
 * @param file - destination PNG path.
 * @param mode - `region` or `full`.
 * @param signal - cancellation.
 * @returns true when the file was written, false when the user cancelled.
 */
async function captureWindows(file, mode, signal) {
  const script = path.join(HERE, 'capture.ps1')
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-STA',
    '-ExecutionPolicy', 'Bypass',
    '-WindowStyle', 'Hidden',
    '-File', script,
    '-Mode', mode,
    '-Out', file,
  ]

  let outcome
  try {
    outcome = await runHelper('powershell.exe', args, signal)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    outcome = await runHelper('pwsh', args, signal)
  }

  const verdict = readVerdict(outcome.stdout)
  if (verdict?.cancelled === true) return false
  if (verdict?.ok !== true) {
    const detail = String(verdict?.error ?? '').trim() || outcome.stderr.trim() || `exit code ${outcome.code}`
    throw new Error(detail)
  }
  return true
}

/**
 * Try one command-line capture tool; a missing executable is not an error.
 * @param executable - tool to launch.
 * @param args - tool arguments.
 * @param file - destination PNG path.
 * @param signal - cancellation.
 * @returns `'missing'` when the tool is not installed, otherwise whether it wrote a file.
 */
async function tryTool(executable, args, file, signal) {
  let outcome
  try {
    outcome = await runHelper(executable, args, signal)
  } catch (error) {
    if (error?.code === 'ENOENT') return 'missing'
    throw error
  }
  void outcome
  return wroteCapture(file)
}

/**
 * Capture with the tools the platform ships or commonly has installed.
 * @param file - destination PNG path.
 * @param mode - `region` or `full`.
 * @param signal - cancellation.
 * @returns true when a file was written, false when the user cancelled.
 */
async function captureTools(file, mode, signal) {
  const region = mode === 'region'
  const candidates = process.platform === 'darwin'
    ? [['screencapture', region ? ['-i', '-x', file] : ['-x', file]]]
    : [
        ['maim', region ? ['-s', file] : [file]],
        ['gnome-screenshot', region ? ['-a', '-f', file] : ['-f', file]],
        ['spectacle', [...(region ? ['-r'] : ['-f']), '-b', '-n', '-o', file]],
        ['scrot', region ? ['-s', file] : [file]],
      ]

  for (const [executable, args] of candidates) {
    const result = await tryTool(executable, args, file, signal)
    if (result !== 'missing') return result
  }
  throw new Error('No capture tool found: macOS ships screencapture; on Linux install one of maim, gnome-screenshot, spectacle or scrot')
}

/**
 * Capture the desktop into a PNG and report where it landed.
 * @param mode - `region` selects an area, `full` takes every display.
 * @param signal - cancellation owned by the dispatching UI request.
 * @returns the saved file, or undefined when the user cancelled.
 */
async function capture(mode, signal) {
  await mkdir(SHOT_DIR, { recursive: true })
  void pruneCaptures()

  const file = path.join(SHOT_DIR, `shot-${Date.now()}.png`)
  const saved = process.platform === 'win32'
    ? await captureWindows(file, mode, signal)
    : await captureTools(file, mode, signal)
  if (!saved) {
    await unlink(file).catch(() => {})
    return undefined
  }
  return { path: file }
}

/**
 * Execute one `/screenshot` invocation.
 * @param invocation - the command invocation carrying raw input and cancellation.
 * @returns the saved PNG path on success, a human-readable failure otherwise.
 */
async function captureCommand(invocation) {
  const tokens = invocation.rawInput.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const mode = tokens.find(token => MODES.has(token)) ?? 'region'
  try {
    const shot = await capture(mode, invocation.signal)
    if (shot === undefined) return { kind: 'error', text: 'Screenshot cancelled.' }
    return { kind: 'success', text: shot.path }
  } catch (error) {
    if (invocation.signal.aborted) return { kind: 'error', text: 'Screenshot cancelled.' }
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'error', text: `Screenshot failed: ${message}` }
  }
}

/**
 * Register the capture command for every composited client.
 * @param ctx - context carrying the command registry.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.commands.register({
    name: 'screenshot',
    description: 'Capture a region of the desktop into this Session',
    input: { hint: '[region|full]' },
    handler: captureCommand,
  }), 'screenshot command')
}
