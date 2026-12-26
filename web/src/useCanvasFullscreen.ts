import { useEffect, useRef, useState } from 'react'
import {
  autoPresent,
  exitScreen,
  fullscreenElement,
  fullscreenRequest,
  installed,
  requestScreen,
} from './fullscreen'

export function useCanvasFullscreen(notify: (message: string) => void) {
  const root = useRef<HTMLDivElement>(null)
  const [native, setNative] = useState(false)
  const [focus, setFocus] = useState(false)
  const [presentation, setPresentation] = useState(false)
  const [tools, setTools] = useState(false)
  const [retryable, setRetryable] = useState(false)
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
      setRetryable(false)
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

  async function enter(el: HTMLElement, stage: boolean, retry = false) {
    if (retry) notify('')
    setRetryable(false)
    const id = ++request.current
    wanted.current = true
    if (stage) {
      setPresentation(true)
      setTools(false)
    }
    if ((focus && !retry) || fullscreenElement(document) === el) return
    ownsScreen.current = stage
    // Fill the viewport even during the native transition. Installed Web
    // Apps already have their own window and might not expose Fullscreen.
    if (stage) setFocus(true)
    const standalone = stage && installed(window)
    const success = await requestScreen(el)
    if (id !== request.current || root.current !== el || !wanted.current) {
      if (success && (!wanted.current || root.current !== el)) await exitScreen(el)
      return
    }
    if (success || fullscreenElement(document) === el) {
      setNative(true)
      setFocus(false)
    } else {
      setFocus(true)
      if (standalone) return
      setRetryable(stage && !!fullscreenRequest(el))
      if (retry) notify('浏览器仍未允许全屏，已保持窗口演示')
      else notify(stage ? '窗口演示 · 点「…」或空白处显示工具' : '浏览器未允许全屏，已铺满当前窗口')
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
  function retryScreen() {
    // Run synchronously from the user's next gesture. Do not restart playback.
    if (root.current && presentation && focus && retryable) void enter(root.current, true, true)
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
  return {
    root,
    active: native || focus,
    focus,
    toggle,
    startPlay,
    endPlay,
    presentation,
    tools,
    setTools,
    retry: presentation && focus && retryable ? retryScreen : undefined,
  }
}
