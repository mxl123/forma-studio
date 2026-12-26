import { useEffect, useRef, useState } from 'react'
import { autoPresent, exitScreen, fullscreenElement, installed, requestScreen } from './fullscreen'

export function useCanvasFullscreen(notify: (message: string) => void) {
  const root = useRef<HTMLDivElement>(null)
  const [native, setNative] = useState(false)
  const [focus, setFocus] = useState(false)
  const [presentation, setPresentation] = useState(false)
  const [tools, setTools] = useState(false)
  const ownsScreen = useRef(false)
  const request = useRef(0)
  const wanted = useRef(false)
  useEffect(() => {
    function sync() {
      const active = !!root.current && fullscreenElement(document) === root.current
      if (active && !wanted.current) {
        // A delayed browser permission response arrived after leaving play.
        void exitScreen(root.current!)
        return
      }
      setNative(active)
      setFocus(false)
      if (!active) {
        wanted.current = false
        ownsScreen.current = false
        setPresentation(false)
        notify('')
      }
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [notify])

  async function enter(el: HTMLElement, stage: boolean) {
    const id = ++request.current
    wanted.current = true
    if (stage) {
      setPresentation(true)
      setTools(false)
    }
    if (focus || fullscreenElement(document) === el) return
    ownsScreen.current = stage
    // Fill the viewport even during the native transition. Installed Web
    // Apps already have their own window and might not expose Fullscreen.
    if (stage) setFocus(true)
    const standalone = stage && installed(window)
    const success = !standalone && (await requestScreen(el))
    if (id !== request.current || root.current !== el || !wanted.current) {
      if (success && (!wanted.current || root.current !== el)) await exitScreen(el)
      return
    }
    if (success || fullscreenElement(document) === el) {
      setNative(true)
      setFocus(false)
    } else {
      setFocus(true)
      if (!standalone)
        notify(stage ? '已铺满浏览器窗口，轻点空白处显示工具' : '浏览器未允许全屏，已铺满当前窗口')
    }
  }

  async function exit(el: HTMLElement) {
    request.current++
    wanted.current = false
    ownsScreen.current = false
    setPresentation(false)
    setFocus(false)
    notify('')
    if (!(await exitScreen(el)) && root.current === el && fullscreenElement(document) === el) {
      wanted.current = true
      notify('请用系统返回手势或 Esc 退出全屏')
    }
  }

  function startPlay() {
    if (root.current && autoPresent(window)) void enter(root.current, true)
  }
  function endPlay() {
    setPresentation(false)
    // Preserve fullscreen that was explicitly enabled before the demo.
    if (root.current && ownsScreen.current) void exit(root.current)
  }
  function toggle(play: boolean) {
    const el = root.current
    if (!el) return
    if (focus || fullscreenElement(document) === el) void exit(el)
    else void enter(el, play && autoPresent(window))
  }
  return { root, active: native || focus, focus, toggle, startPlay, endPlay, presentation, tools, setTools }
}
