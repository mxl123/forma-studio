import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react'
import {
  Bold,
  Heading2,
  ImagePlus,
  TextSelect,
  List,
  ListChecks,
  Upload,
  Download,
  Pencil,
  MessageSquarePlus,
  Eye,
} from 'lucide-react'
import { type Anchor, type Detail } from './core'
import { LiveEditor, LiveStatus, type LiveDocument } from './LiveDocument'
import { downloadMarkdown, uploadImage } from './assets'
import { Modal, Notice } from './ui'
import './reading.css'
const Rendered = lazy(() => import('./Rendered'))

type Incoming = {
  body: string
  files: Map<string, File>
  omitted: number
  base: string
  revision?: number
}

function withinLimit(markdown: string) {
  if (markdown.includes('\0') || new Blob([markdown]).size > 512 * 1024)
    throw Error('正文内容异常或超过 512 KiB')
}
function describeError(err: unknown) {
  return err instanceof Error ? err.message : '操作失败，请重试'
}

// Parse the document locally. Embedded images are staged but never uploaded
// until the author explicitly accepts this import.
async function extract(file: File, base: string, revision?: number): Promise<Incoming> {
  if (file.size > 10 * 1024 * 1024) throw Error('文件不能超过 10 MiB')
  const files = new Map<string, File>()
  const placeholder = (f: File) => {
    if (f.size > 2 * 1024 * 1024 || files.size >= 128) throw Error('导入图片应小于 2 MiB，最多 128 张')
    const key = '【待导入图片 ' + (files.size + 1) + '】'
    files.set(key, f)
    return key
  }
  if (!/\.docx$/i.test(file.name)) {
    const text = (await file.text()).replace(/\r\n?/g, '\n')
    const body = text.replace(
      /!\[([^\]\n]*)\]\(data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/]+=*)\)/g,
      (_, alt: string, kind: string, payload: string) => {
        if (payload.length > 2796204) throw Error('嵌入图片超过 2 MiB，请压缩后再试')
        const bytes = Uint8Array.from(atob(payload), (s) => s.charCodeAt(0))
        return placeholder(new File([bytes], (alt || '图片') + '.' + kind, { type: 'image/' + kind }))
      },
    )
    return { body, files, omitted: 0, base, revision }
  }
  const { unzipSync, strFromU8 } = await import('fflate')
  const seen = new Set<string>()
  const entry = 'word/document.xml'
  const rel = 'word/_rels/document.xml.rels'
  const media = /^word\/media\/[\w .-]+\.(png|jpg|jpeg|webp)$/i
  let total = 0
  const content = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      const allowed = f.name === entry || f.name === rel || media.test(f.name)
      if (!allowed || seen.has(f.name) || f.originalSize > (f.name === entry ? 6 : 2) * 1024 * 1024)
        return false
      seen.add(f.name)
      total += f.originalSize
      if (total > 20 * 1024 * 1024 || seen.size > 130) throw Error('文件解压后过大，请精简后再试')
      return true
    },
  })
  const parseXML = (bytes: Uint8Array) => {
    const source = strFromU8(bytes)
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('不支持此文档类型')
    const xml = new DOMParser().parseFromString(source, 'application/xml')
    if (xml.querySelector('parsererror')) throw Error('Word 文件结构异常')
    return xml
  }
  const all = (el: Document | Element, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag))
  const xml = content[entry]
  if (!xml) throw Error('找不到正文或正文过大，请导出为 Markdown 重试')
  const root = all(parseXML(xml), 'body')[0]
  if (!root) throw Error('无法解析文件正文')
  const paths = new Map<string, string>()
  if (content[rel]) {
    for (const link of all(parseXML(content[rel]), 'Relationship')) {
      if (link.getAttribute('TargetMode') === 'External') continue
      const target = link.getAttribute('Target') ?? ''
      const path = target.startsWith('/') ? target.slice(1) : 'word/' + target
      if (media.test(path) && content[path]) paths.set(link.getAttribute('Id') ?? '', path)
    }
  }
  let omitted = 0
  const keys = new Map<string, string>()
  const text = (el: Element) =>
    all(el, '*')
      .map((child) => {
        if (child.localName === 't') return child.textContent ?? ''
        if (child.localName === 'tab') return '    '
        if (child.localName === 'br') return '  \n'
        if (child.localName !== 'blip' && child.localName !== 'imagedata') return ''
        const id = child.getAttribute('r:embed') || child.getAttribute('r:id') || ''
        const path = paths.get(id)
        if (!path) {
          omitted++
          return '【图片未导入】'
        }
        const existing = keys.get(path)
        if (existing) return existing
        const format = media.exec(path)![1].toLowerCase().replace('jpg', 'jpeg')
        const key = placeholder(
          new File([content[path].slice().buffer], path.split('/').pop()!, { type: 'image/' + format }),
        )
        keys.set(path, key)
        return key
      })
      .join('')
  const body = Array.from(root.children)
    .map((child) => {
      if (child.localName === 'p') {
        const heading = all(child, 'pStyle')[0]
          ?.getAttribute('w:val')
          ?.match(/^(?:Heading|标题)\s*([1-6])$/i)
        const prefix = heading ? '#'.repeat(Number(heading[1])) + ' ' : all(child, 'numPr').length ? '- ' : ''
        return prefix + text(child)
      }
      if (child.localName === 'tbl') {
        const rows = all(child, 'tr').map((row) =>
          all(row, 'tc').map((cell) => text(cell).replaceAll('|', '\\|')),
        )
        if (!rows.length) return ''
        rows.splice(
          1,
          0,
          rows[0].map(() => '---'),
        )
        return rows.map((r) => '| ' + r.join(' | ') + ' |').join('\n')
      }
      return ''
    })
    .filter(Boolean)
    .join('\n\n')
  return { body, files, omitted, base, revision }
}

function ImportPicture({ file }: { file: File }) {
  const [url, setURL] = useState('')
  useEffect(() => {
    const reader = new FileReader()
    reader.onload = () => setURL(String(reader.result))
    reader.readAsDataURL(file)
    return () => reader.abort()
  }, [file])
  return url ? <img src={url} alt={file.name} loading="lazy" /> : null
}

function DocumentPlaceholder() {
  return (
    <div className="doc-placeholder" role="status" aria-label="正在载入需求文档" aria-busy="true">
      <span />
      <span />
      <span />
      <span />
    </div>
  )
}

export function Article({
  value,
  openPage,
  header,
}: {
  value: string
  openPage?: (id: string) => void
  header?: ReactNode
}) {
  return (
    <Suspense fallback={<DocumentPlaceholder />}>
      {header}
      <Rendered value={value} openPage={openPage} />
    </Suspense>
  )
}

type Props = {
  onPreview: (node: HTMLDivElement | null) => void
  d: Detail
  live?: LiveDocument
  openPage: (id: string) => void
  edit: boolean
  comment: boolean
  change: (s: string) => void
  annotate: (a: Anchor) => void
  focus?: { quote: string; tick: number }
}
export function DocumentView({
  onPreview,
  d,
  edit,
  comment,
  change,
  annotate,
  focus,
  openPage,
  live,
}: Props) {
  const [editing, setEditing] = useState(false)
  const [quote, setQuote] = useState('')
  const [incoming, setIncoming] = useState<Incoming>()
  const [working, setWorking] = useState('')
  const [drag, setDrag] = useState(false)
  const pictures = useRef<HTMLInputElement>(null)
  const latest = useRef({ d, live, edit })
  latest.current = { d, live, edit }
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const canEdit = edit && (!live || live.ready)
  useEffect(() => {
    if (!edit) {
      setEditing(false)
      setIncoming(undefined)
    }
  }, [edit])
  const [error, setError] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      view.current = node
      onPreview(node)
    },
    [onPreview],
  )
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!focus?.quote) return
    setEditing(false)
    setError('')
    let observer: MutationObserver | undefined
    const highlight = () => {
      const el = view.current?.querySelector('.markdown')
      if (!el) return
      observer?.disconnect()
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      const nodes: Node[] = []
      let full = ''
      let node
      while ((node = walker.nextNode())) {
        nodes.push(node)
        full += node.textContent ?? ''
      }
      const start = full.indexOf(focus.quote)
      if (start < 0) {
        setError('未找到完整原文，请结合讨论中的引文核对。')
        return
      }
      const end = start + focus.quote.length
      let offset = 0
      const range = new Range()
      for (const n of nodes) {
        const next = offset + (n.textContent?.length ?? 0)
        if (start >= offset && start < next) range.setStart(n, start - offset)
        if (end > offset && end <= next) {
          range.setEnd(n, end - offset)
          break
        }
        offset = next
      }
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    }
    const frame = requestAnimationFrame(() => {
      if (!view.current) return
      observer = new MutationObserver(highlight)
      observer.observe(view.current, { childList: true, subtree: true })
      highlight()
    })
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [focus])
  function current() {
    if (
      !mounted.current ||
      !latest.current.edit ||
      latest.current.d.id !== d.id ||
      latest.current.live !== live ||
      (live && !live.ready)
    )
      throw Error('编辑权限或连接已变化，请核对最新工作草稿')
    return live?.text ?? latest.current.d.document
  }
  function write(next: string, pos?: number, end?: number) {
    withinLimit(next)
    if (live) {
      live.replace(next, pos, end)
      return
    }
    change(next)
    if (pos !== undefined)
      requestAnimationFrame(() => {
        area.current?.focus()
        area.current?.setSelectionRange(pos, end ?? pos)
      })
  }
  function selection() {
    const text = current()
    return (
      live?.selection() ?? {
        text,
        start: area.current?.selectionStart ?? text.length,
        end: area.current?.selectionEnd ?? text.length,
      }
    )
  }
  function wrap(prefix: string, suffix = '', fallback = '文字') {
    try {
      const { text, start, end } = selection()
      const before = text.slice(0, start)
      const line = suffix || !before || before.endsWith('\n') ? '' : '\n'
      const content = text.slice(start, end) || fallback
      const pos = start + line.length + prefix.length
      write(before + line + prefix + content + suffix + text.slice(end), pos, pos + content.length)
    } catch (e) {
      setError(describeError(e))
    }
  }
  async function insertImages(files: File[]) {
    if (!canEdit || !files.length || working) return
    setError('')
    setWorking('正在准备图片…')
    try {
      if (files.length > 128) throw Error('每次最多插入 128 张图片')
      const parts = []
      for (const f of files) {
        current()
        setWorking('正在导入图片 ' + (parts.length + 1) + ' / ' + files.length)
        parts.push(await uploadImage(d, f))
      }
      const { start, end, text } = selection()
      if (editing) {
        const md = parts.join('\n\n')
        write(text.slice(0, start) + md + text.slice(end), start + md.length)
      } else {
        write([text, ...parts].filter(Boolean).join('\n\n'))
        requestAnimationFrame(() => view.current?.scrollTo({ top: view.current.scrollHeight }))
      }
    } catch (e) {
      setError(describeError(e))
    } finally {
      setWorking('')
    }
  }
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    setError('')
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setWorking('正在读取文档…')
    try {
      await live?.flush()
      const result = await extract(f, current(), live?.revision)
      withinLimit(result.body)
      if (!result.body.trim()) throw Error('未提取到有效正文')
      setIncoming(result)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setWorking('')
    }
  }
  async function accept(append: boolean) {
    if (!incoming || working) return
    setWorking('正在核对文档…')
    setError('')
    const verify = () => {
      const now = current()
      if (!append && (now !== incoming.base || incoming.revision !== live?.revision))
        throw Error('正文已变化。请重新导入并核对新版，或将内容追加到末尾。')
      return now
    }
    try {
      verify()
      let text = incoming.body
      let n = 0
      for (const [key, file] of incoming.files) {
        verify()
        setWorking('正在导入图片 ' + ++n + ' / ' + incoming.files.size)
        const uploaded = await uploadImage(d, file)
        text = text.replaceAll(key, () => uploaded)
      }
      await live?.flush()
      const now = verify()
      write(append && now ? now + '\n\n' + text : text)
      setIncoming(undefined)
      setEditing(false)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setWorking('')
    }
  }
  function closeImport() {
    if (!working) {
      setIncoming(undefined)
      setError('')
    }
  }
  function select() {
    const s = window.getSelection()
    setQuote(
      s && view.current?.contains(s.anchorNode) && view.current?.contains(s.focusNode)
        ? s.toString().trim().slice(0, 1000)
        : '',
    )
  }
  return (
    <section
      className={'document' + (drag ? ' image-drag' : '')}
      onDragOver={(e) => {
        if (!canEdit || !e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDrag(false)
      }}
      onDrop={(e) => {
        setDrag(false)
        if (!canEdit || !e.dataTransfer.files.length || e.defaultPrevented) return
        e.preventDefault()
        void insertImages(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="row doc-tools" role="group" aria-label="文档工具">
        {editing && canEdit ? (
          <div className="inline-form tight">
            <button className="icon" title="二级标题" onClick={() => wrap('## ')}>
              <Heading2 />
            </button>
            <button className="icon" title="粗体" onClick={() => wrap('**', '**')}>
              <Bold />
            </button>
            <button className="icon" title="列表" onClick={() => wrap('- ')}>
              <List />
            </button>
            <select
              className="insert-page"
              aria-label="插入画板引用"
              value=""
              onChange={(e) => {
                const page = d.design.pages.find((p) => p.id === e.target.value)
                if (page) wrap('[', '](#page/' + page.id + ')', page.name)
              }}
            >
              <option disabled value="">
                关联画板
              </option>
              {d.design.pages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.name}
                </option>
              ))}
            </select>
            <button className="icon" title="待办事项" onClick={() => wrap('- [ ] ')}>
              <ListChecks />
            </button>
          </div>
        ) : (
          <small className="fill doc-hint">
            {comment && <TextSelect size={15} aria-hidden />}
            {comment ? '选中文字即可添加批注' : '需求文档'}
          </small>
        )}
        <div className="inline-form tight doc-actions">
          {!editing && quote && comment && (
            <button
              className="primary"
              onClick={() => {
                annotate({ type: 'document', quote })
                setQuote('')
              }}
            >
              <MessageSquarePlus />
              批注
            </button>
          )}
          {edit && (
            <>
              <input
                ref={pictures}
                hidden
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                aria-label="选择图片"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  void insertImages(list)
                }}
              />
              <button
                className="icon insert-image"
                disabled={!canEdit || !!working}
                title={
                  editing ? '插入图片 · 支持粘贴和拖入，最大 12 MiB' : '追加图片到文档末尾 · 最大 12 MiB'
                }
                aria-label="插入图片"
                onClick={() => pictures.current?.click()}
              >
                <ImagePlus />
                <span>图片</span>
              </button>
              <input type="file" ref={file} hidden accept=".docx,.txt,.md,.markdown" onChange={upload} />
              <button
                className="icon"
                disabled={!canEdit || !!working}
                title="导入 Word、Markdown 或文本"
                onClick={() => file.current?.click()}
              >
                <Upload />
              </button>
            </>
          )}
          <button
            className="icon"
            title="下载 Markdown"
            onClick={() => downloadMarkdown(d).catch((e) => setError(describeError(e)))}
          >
            <Download />
          </button>
          {edit && (
            <button
              className="primary doc-toggle"
              disabled={(!editing && !canEdit) || !!working}
              onClick={() => {
                setEditing(!editing)
                setQuote('')
              }}
            >
              {editing ? (
                <>
                  <Eye />
                  预览
                </>
              ) : (
                <>
                  <Pencil />
                  编辑
                </>
              )}
            </button>
          )}
        </div>
      </div>
      {(live || working) && (
        <div className="live-info">
          <LiveStatus live={live} />
          {working && <small role="status">{working}</small>}
        </div>
      )}
      {error && !incoming && (
        <div onClick={() => setError('')}>
          <Notice>{error}</Notice>
        </div>
      )}
      {editing && edit ? (
        live ? (
          <LiveEditor live={live} onFiles={(files) => void insertImages(files)} />
        ) : (
          <textarea
            onPaste={(e) => {
              if (!e.clipboardData.files.length) return
              e.preventDefault()
              void insertImages(Array.from(e.clipboardData.files))
            }}
            className="md-input"
            ref={area}
            autoFocus
            aria-label="编辑 Markdown 需求"
            value={d.document}
            onChange={(e) => change(e.target.value)}
            placeholder="用 Markdown 写下需求…"
          />
        )
      ) : (
        <div ref={attach} className="doc-scroll" onMouseUp={select} onKeyUp={select} onTouchEnd={select}>
          <Article
            header={
              <div className="prd-meta">
                <strong>PRD</strong> <code>v{d.version}</code> {d.author && <span>{d.author}</span>}
                <span>{d.design.pages.length} 个画板</span>
              </div>
            }
            value={d.document}
            openPage={(id) => {
              if (d.design.pages.some((p) => p.id === id)) openPage(id)
              else setError('关联的画板已移除。')
            }}
          />
        </div>
      )}
      {incoming && (
        <Modal title="核对导入内容" wide close={closeImport}>
          <div className="stack">
            <p className="muted">
              已在本机提取正文{incoming.files.size ? '和 ' + incoming.files.size + ' 张图片' : ''}
              。确认后将写入工作草稿，原批注、修订和权限不会导入。
            </p>
            {incoming.omitted > 0 && (
              <Notice>有 {incoming.omitted} 张外部、过大或不支持的图片无法导入。</Notice>
            )}
            <div className="preview">
              <Article value={incoming.body} />
            </div>
            {incoming.files.size > 0 && (
              <div className="live-thumbs">
                {Array.from(incoming.files, ([key, file]) => (
                  <figure key={key}>
                    <ImportPicture file={file} />
                    <figcaption>{key}</figcaption>
                  </figure>
                ))}
              </div>
            )}
            {working && <small role="status">{working}</small>}
            {error && <Notice>{error}</Notice>}
            <div className="actions">
              <button className="soft" disabled={!!working || !canEdit} onClick={() => accept(false)}>
                替换正文
              </button>
              <button className="primary" disabled={!!working || !canEdit} onClick={() => accept(true)}>
                追加到末尾
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
