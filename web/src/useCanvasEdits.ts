import { canvasBytes } from './canvasBytes'
import { useLayoutEffect, useRef } from 'react'
import { equalDesign } from './canvasMerge'
import { changePages, type PageChange } from './pageActions'
import type { Design } from './protoData'

type PageNavigation = { from: string; to: string }
type Snapshot = { design: Design; navigation?: PageNavigation }
type Session = { before: Snapshot[]; after: Snapshot[]; expected: Design; key?: string; time: number }
export type CanvasEdits = ReturnType<typeof useCanvasEdits>

// Keep a single undo stack for the page list, inspector and canvas, even if
// the user temporarily switches to the document while organizing pages.
export function useCanvasEdits(
  design: Design,
  allowed: boolean,
  onChange: (next: Design) => void,
  notify: (message: string) => void,
) {
  const history = useRef<Session>({ before: [], after: [], expected: design, time: 0 })
  const external = !equalDesign(history.current.expected, design)
  useLayoutEffect(() => {
    if (external || !allowed) history.current = { before: [], after: [], expected: design, time: 0 }
  }, [design, external, allowed])
  function save(next: Design, key?: string, navigation?: PageNavigation) {
    if (!allowed) return false
    if (canvasBytes(next, design) > 6 * 1024 * 1024) {
      notify('原型已超过 6 MiB，请减少图片或页面数量。')
      return false
    }
    const h = history.current
    if (!key || h.key !== key || Date.now() - h.time > 700)
      h.before = [...h.before.slice(-49), { design, navigation }]
    h.after = []
    h.key = key
    h.time = Date.now()
    h.expected = next
    onChange(next)
    return true
  }
  function undo(redo = false) {
    if (!allowed || external) return
    const h = history.current
    const next = (redo ? h.after : h.before).pop()
    if (!next) return
    const stack = redo ? h.before : h.after
    stack.push({ design, navigation: next.navigation })
    h.key = undefined
    h.expected = next.design
    onChange(next.design)
    return redo ? next.navigation?.to : next.navigation?.from
  }
  function page(id: string, action: PageChange) {
    if (!allowed) return
    const target = design.pages.find((p) => p.id === id)
    if (!target) return
    if (typeof action === 'object' && 'previous' in action && action.previous !== target.name) {
      notify('协作者刚刚修改了页面名称，请核对后重新命名。')
      return
    }
    const result = changePages(design, id, action)
    if (!result) return
    if (
      action === 'delete' &&
      !confirm('删除「' + target.name + '」？指向它的跳转会一起移除，已有批注将失去画面定位。')
    )
      return
    if (save(result.design, undefined, { from: id, to: result.focus })) return result.focus
  }
  return {
    save,
    undo,
    page,
    external,
    canUndo: allowed && !external && !!history.current.before.length,
    canRedo: allowed && !external && !!history.current.after.length,
  }
}
