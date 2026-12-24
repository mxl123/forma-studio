import { useLayoutEffect, useRef } from 'react'
import { EditorState, StateEffect, StateField, Transaction, type Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, placeholder } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { sendableUpdates } from '@codemirror/collab'
import type { LiveDocument } from './LiveDocument'
import type { LivePeer } from './liveBuffer'

function color(client: string) {
  let n = 0
  for (const ch of client) n = (n * 31 + ch.charCodeAt(0)) | 0
  return 'peer-' + (Math.abs(n) % 5)
}

class Caret extends WidgetType {
  name: string
  style: string
  constructor(peer: LivePeer) {
    super()
    this.name = peer.name
    this.style = color(peer.client)
  }
  eq(other: Caret) {
    return this.name === other.name && this.style === other.style
  }
  toDOM() {
    const node = document.createElement('span')
    node.className = 'live-caret ' + this.style
    const caption = node.appendChild(document.createElement('span'))
    caption.textContent = this.name
    node.title = this.name
    node.setAttribute('aria-hidden', 'true')
    return node
  }
}

const showPeers = StateEffect.define<LivePeer[]>()
const markerField = StateField.define({
  create() {
    return Decoration.none
  },
  update(value, tx) {
    const list = tx.effects.find((e) => e.is(showPeers))
    if (!list) return value.map(tx.changes)
    const ranges: Range<Decoration>[] = []
    const pending = sendableUpdates(tx.state)
    for (const peer of list.value) {
      let a = peer.anchor,
        h = peer.head
      if (a < 0 || h < 0) continue
      for (const update of pending) {
        a = update.changes.mapPos(Math.min(a, update.changes.length))
        h = update.changes.mapPos(Math.min(h, update.changes.length))
      }
      if (a > tx.newDoc.length || h > tx.newDoc.length) continue
      ranges.push(Decoration.widget({ widget: new Caret(peer), side: 1 }).range(h))
      if (a !== h)
        ranges.push(
          Decoration.mark({ class: 'live-selection ' + color(peer.client) }).range(
            Math.min(a, h),
            Math.max(a, h),
          ),
        )
    }
    return Decoration.set(ranges, true)
  },
  provide: (f) => EditorView.decorations.from(f),
})

const fileHandlers = new WeakMap<EditorView, (files: File[]) => boolean>()
function extensions(live: LiveDocument) {
  return [
    history(),
    EditorState.transactionFilter.of((tr) => {
      if (!tr.docChanged || tr.annotation(Transaction.remote)) return tr
      if (tr.newDoc.length > 524288 / 3 && new Blob([tr.newDoc.toString()]).size > 524288) {
        queueMicrotask(() => live.limit())
        return []
      }
      return tr
    }),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.lineWrapping,
    markerField,
    placeholder('用 Markdown 写下需求…'),
    EditorView.contentAttributes.of({ 'aria-label': '编辑 Markdown 需求', spellcheck: 'false' }),
    EditorView.domEventHandlers({
      paste(e, view) {
        return e.clipboardData?.files.length
          ? (fileHandlers.get(view)?.(Array.from(e.clipboardData.files)) ?? false)
          : false
      },
      drop(e, view) {
        const files = Array.from(e.dataTransfer?.files ?? [])
        if (!files.length) return false
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
        if (pos != null) view.dispatch({ selection: { anchor: pos } })
        return fileHandlers.get(view)?.(files) ?? false
      },
    }),
  ]
}

export default function LiveSurface({
  live,
  onFiles,
}: {
  live: LiveDocument
  onFiles?: (files: File[]) => void
}) {
  const target = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const filesRef = useRef(onFiles)
  filesRef.current = onFiles
  useLayoutEffect(() => {
    const initial = live.editorState
    if (!initial || !target.current) return
    const configured = initial.field(markerField, false) !== undefined
    const state = configured
      ? initial
      : initial.update({
          effects: StateEffect.appendConfig.of(extensions(live)),
        }).state
    live.edited(state)
    const v = new EditorView({
      parent: target.current,
      state,
      dispatchTransactions(trs, view) {
        view.update(trs)
        live.edited(view.state)
      },
    })
    fileHandlers.set(v, (files) => {
      const fn = filesRef.current
      if (!fn) return false
      fn(files)
      return true
    })
    viewRef.current = v
    const detach = live.attach({
      apply: (tx) => v.update([tx]),
      focus: () => v.focus(),
      composing: () => v.composing,
    })
    v.focus()
    return () => {
      detach()
      fileHandlers.delete(v)
      v.destroy()
      viewRef.current = null
    }
  }, [live])
  useLayoutEffect(() => {
    const v = viewRef.current
    if (!v || v.composing) return
    const peers = live.peers.filter((p) => p.revision === live.revision)
    v.dispatch({ effects: showPeers.of(peers), annotations: Transaction.addToHistory.of(false) })
  }, [live, live.peers, live.revision])
  return <div ref={target} className="live-editor" />
}
