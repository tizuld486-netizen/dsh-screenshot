/**
 * Client half of the screenshot bundle: a camera button floating in the
 * composer card's top-right corner and the host round trip that turns the
 * captured PNG into a composer attachment.
 */
window.__ModuleLoader__.load({
  id: 'dsh-composer-screenshot',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace shared with the `locale` slot option. */
    const NS = 'dsh-composer-screenshot'
    const STYLE_ID = 'dsh-screenshot-style'

    const DICTIONARIES = {
      en: {
        'button.title': 'Screenshot: click to select an area, right-click for the whole screen',
        'button.label': 'Screenshot',
        'error.notReady': 'Screenshot plugin is not ready: the Session service is unavailable',
        'error.noChannel': 'The command channel is unavailable',
        'error.commandFailed': 'The screenshot command failed',
        'error.noCommand': '/screenshot is not registered on the Host',
        'error.incomplete': 'The screenshot did not finish',
        'error.noPath': 'The screenshot returned no file path',
        'error.readFailed': 'Could not read the screenshot file: {reason}',
        'error.readNoBytes': 'Could not read the screenshot file: the Host returned no bytes',
        'error.busy': 'The composer is busy, so the screenshot was not inserted',
      },
      zh: {
        'button.title': '截图：点击框选区域，右键截取全屏',
        'button.label': '截图',
        'error.notReady': '截图插件未就绪：会话服务不可用',
        'error.noChannel': '远程命令通道不可用',
        'error.commandFailed': '截图命令调用失败',
        'error.noCommand': 'Host 端未注册 /screenshot 命令',
        'error.incomplete': '截图未完成',
        'error.noPath': '截图没有返回文件路径',
        'error.readFailed': '读取截图文件失败：{reason}',
        'error.readNoBytes': '读取截图文件失败：Host 没有返回字节',
        'error.busy': '输入框正忙，截图未插入',
      },
    }

    const CSS = `
.dsh-shot-slot {
  position: absolute;
  top: 6px;
  right: 8px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: flex-end;
}
.dsh-shot {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, inherit);
  opacity: 0.85;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, opacity 120ms ease;
}
.dsh-shot:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.16));
  color: var(--dsw-alias-label-secondary, inherit);
  opacity: 1;
}
.dsh-shot:focus-visible {
  outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px;
}
.dsh-shot:disabled {
  cursor: default;
  opacity: 0.45;
}
.dsh-shot svg {
  display: block;
  width: 15px;
  height: 15px;
}
@keyframes dsh-shot-spin {
  to { transform: rotate(360deg); }
}
.dsh-shot[data-busy='true'] svg {
  animation: dsh-shot-spin 900ms linear infinite;
}
`

    /** Install the small stylesheet once per page. */
    function ensureStyle() {
      if (typeof document === 'undefined' || document.getElementById(STYLE_ID) !== null) return
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /** The outline camera the composer row already visually rhymes with. */
    const CameraIcon = React.memo(function CameraIcon() {
      return h('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M4 8.5h2.6l1.3-2h8.2l1.3 2H20a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 20 18.5H4A1.5 1.5 0 0 1 2.5 17v-7A1.5 1.5 0 0 1 4 8.5Z' }),
      h('circle', { cx: 12, cy: 13.2, r: 3.2 }))
    })

    /** A quiet spinner: one arc that turns while the selection overlay is up. */
    const SpinnerIcon = React.memo(function SpinnerIcon() {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
        h('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', strokeWidth: 1.7, opacity: 0.25 }),
        h('path', { d: 'M20 12a8 8 0 0 0-8-8', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }))
    })

    /**
     * Translate one key, falling back to the English source text.
     * @param t - translator handed to slot components, when present.
     * @param key - dictionary key.
     * @param fallback - English text used when no translator is available.
     * @returns the localized string.
     */
    function translate(t, key, fallback) {
      try {
        const text = typeof t === 'function' ? t(key) : undefined
        return typeof text === 'string' && text.length > 0 && text !== key ? text : fallback
      } catch {
        return fallback
      }
    }

    /**
     * Ask the Host for one capture, read the PNG it saved, and attach it.
     * @param ctx - Client plugin context.
     * @param sessionId - Session whose composer receives the image.
     * @param conversation - Session-scoped conversation service.
     * @param input - Session input facade.
     * @param mode - `region` for a selection overlay, `full` for every display.
     * @param t - translator for user-facing failures.
     */
    async function captureIntoSession(ctx, sessionId, conversation, input, mode, t) {
      const remote = ctx.remote
      const commands = remote?.commands
      if (typeof commands?.execute !== 'function') throw new Error(translate(t, 'error.noChannel', DICTIONARIES.en['error.noChannel']))
      const executed = await commands.execute(sessionId, `/screenshot ${mode}`, [])
      if (!executed?.ok) throw new Error(executed?.error?.message ?? translate(t, 'error.commandFailed', DICTIONARIES.en['error.commandFailed']))
      if (executed.value === undefined) throw new Error(translate(t, 'error.noCommand', DICTIONARIES.en['error.noCommand']))
      const result = executed.value.result ?? {}
      if (result.kind !== 'success') {
        const text = typeof result.text === 'string' && result.text.length > 0
          ? result.text
          : translate(t, 'error.incomplete', DICTIONARIES.en['error.incomplete'])
        // A cancelled selection is not a failure: say so and leave the draft alone.
        if (/cancel/i.test(text)) {
          input.notify('info', text)
          return
        }
        throw new Error(text)
      }
      const filePath = String(result.text ?? '').trim()
      if (!/\.png$/i.test(filePath)) throw new Error(translate(t, 'error.noPath', DICTIONARIES.en['error.noPath']))
      const read = await remote.workspaceFiles.readBytes(sessionId, filePath, {})
      if (!read?.ok) {
        const why = read?.error?.message ?? read?.error?.code ?? 'unknown error'
        throw new Error(translate(t, 'error.readFailed', DICTIONARIES.en['error.readFailed']).replace('{reason}', String(why)))
      }
      const raw = read.value?.data
      if (raw === undefined) throw new Error(translate(t, 'error.readNoBytes', DICTIONARIES.en['error.readNoBytes']))
      const data = new Uint8Array(raw)
      const name = filePath.split(/[\\/]/).pop() ?? 'screenshot.png'
      const file = new File([data], name, { type: 'image/png' })
      const drafts = conversation.createDrafts(sessionId, [file], true)
      const ids = drafts.map(draft => draft.id)
      if (input.addAttachments(ids) === false) {
        conversation.releaseDraftAttachments?.(drafts)
        throw new Error(translate(t, 'error.busy', DICTIONARIES.en['error.busy']))
      }
      input.focus()
    }

    /**
     * The camera button that floats in the composer's top-right corner.
     * @param props - slot props plus the injected binding.
     */
    function ScreenshotButton(props) {
      const [busy, setBusy] = React.useState(false)
      const busyRef = React.useRef(false)
      const t = props.t

      const shoot = React.useCallback((mode) => {
        if (busyRef.current) return
        busyRef.current = true
        setBusy(true)
        Promise.resolve()
          .then(() => props.captureScreen(mode, t))
          .catch((error) => {
            props.notify('error', error instanceof Error ? error.message : String(error))
          })
          .finally(() => {
            busyRef.current = false
            setBusy(false)
          })
      }, [props, t])

      return h('div', { className: 'dsh-shot-slot' },
        h('button', {
          type: 'button',
          className: 'dsh-shot',
          'data-busy': busy ? 'true' : 'false',
          disabled: busy,
          title: translate(t, 'button.title', DICTIONARIES.en['button.title']),
          'aria-label': translate(t, 'button.label', DICTIONARIES.en['button.label']),
          onMouseDown: event => event.stopPropagation(),
          onClick: (event) => {
            event.preventDefault()
            event.stopPropagation()
            shoot('region')
          },
          onContextMenu: (event) => {
            event.preventDefault()
            event.stopPropagation()
            shoot('full')
          },
        },
        h(busy ? SpinnerIcon : CameraIcon)))
    }

    return {
      inject: ['slots', 'remote', 'remote.commands', 'remote.workspaceFiles', 'sessions', 'locale'],
      apply(ctx) {
        ensureStyle()
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'dsh-screenshot: dictionaries')
        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay',
          id: 'screenshot',
          order: 15,
          locale: NS,
          inject: (sessionId) => {
            const actx = ctx.sessions?.scope(sessionId)
            const conversation = actx?.get('conversation')
            if (conversation === undefined) {
              return {
                captureScreen: () => Promise.reject(new Error(DICTIONARIES.en['error.notReady'])),
                notify: () => {},
              }
            }
            const input = conversation.input.for(actx)
            return {
              captureScreen: (mode, translator) => captureIntoSession(ctx, sessionId, conversation, input, mode, translator),
              notify: (level, text) => input.notify(level, text),
            }
          },
        }, ScreenshotButton))
      },
    }
  },
})
