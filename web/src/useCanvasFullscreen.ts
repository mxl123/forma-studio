import { useEffect, useRef, useState } from 'react'

export function useCanvasFullscreen(notify: (message: string) => void) {
  const root = useRef<HTMLDivElement>(null)
  const [native, setNative] = useState(false)
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    function sync() {
      setNative(!!root.current && document.fullscreenElement === root.current)
      setFocus(false)
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  async function toggle() {
    const el = root.current
    if (!el) return
    if (focus) {
      setFocus(false)
      notify('')
      return
    }
    if (document.fullscreenElement === el) {
      try {
        await document.exitFullscreen()
      } catch {
        notify('请按 Esc 退出全屏')
      }
      return
    }
    try {
      await el.requestFullscreen()
    } catch {
      if (root.current !== el) return
      setFocus(true)
      notify('浏览器未允许全屏，已铺满当前窗口。按 Esc 可退出。')
    }
  }
  return { root, active: native || focus, focus, toggle }
}
