import { BehaviorInspector, JumpControl } from './BehaviorInspector'
import { PreviewControl, type PreviewProps } from './LogicEditor'
import { PageRow } from './PageRow'
import type { RunPage } from './pageActions'
import { shiftLayer } from './layerOrder'
import { LayerTools } from './LayerTools'
import { members, type LayerControls } from './layerActions'
import { LayerList } from './DesignNav'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check, Copy, Fingerprint, Plus, Trash2, Upload, X } from 'lucide-react'
import {
  bound,
  clamp,
  defaults,
  devices,
  images,
  imageURL,
  type Connector,
  type Design,
  type Device,
  type Layer,
  type Page,
} from './protoData'
import { IconField } from './IconPalette'

type PanelProps = PreviewProps & {
  extra?: ReactNode
  page: Page
  design: Design
  connectors: Connector[]
  selected?: Layer
  controls: LayerControls
  close: () => void
  save: (d: Design, key?: string) => void
  changePage: (p: Page, key?: string) => void
  changeLayer: (l: Layer, key?: string) => void
  select: (id?: string) => void
  runPage: RunPage
  copy: () => void
  remove: () => void
  wide: boolean
  reveal: (layer: Layer) => void
  interactions: boolean
  setInteractions: (flag: boolean) => void
  layers: boolean
  setLayers: (flag: boolean) => void
}

function NumberField({
  name,
  value,
  min = 0,
  max = 3000,
  set,
}: {
  name: string
  value: number
  min?: number
  max?: number
  set: (n: number) => void
}) {
  const [draft, write] = useState(String(value))
  useEffect(() => write(String(value)), [value])
  return (
    <label>
      {name}
      <input
        type="number"
        value={draft}
        min={min}
        max={max}
        onChange={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={() => {
          const next = draft === '' ? value : clamp(Number(draft), min, max)
          write(String(next))
          if (value !== next) set(next)
        }}
      />
    </label>
  )
}
function ColorField({ name, value, set }: { name: string; value: string; set: (v: string) => void }) {
  const [draft, write] = useState(value)
  useEffect(() => write(value), [value])
  return (
    <label>
      {name}
      <span className="fp-color">
        <input
          type="color"
          aria-label={name + '色板'}
          value={value.slice(0, 7)}
          onChange={(e) => set(e.target.value)}
        />
        <input
          value={draft}
          aria-label={name + '色值'}
          maxLength={9}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={() => {
            if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(draft)) set(draft)
            else write(value)
          }}
        />
      </span>
    </label>
  )
}
async function compress(file: File) {
  if (file.size > 12 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('请选择不超过 12 MB 的 JPEG、PNG 或 WebP 图片')
  const bitmap = await createImageBitmap(file)
  try {
    const cvs = document.createElement('canvas')
    const ctx = cvs.getContext('2d')
    if (!ctx) throw Error()
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    for (const factor of [1, 0.75, 0.5, 0.35]) {
      cvs.width = Math.max(1, Math.floor(bitmap.width * scale * factor))
      cvs.height = Math.max(1, Math.floor(bitmap.height * scale * factor))
      ctx.drawImage(bitmap, 0, 0, cvs.width, cvs.height)
      const src = cvs.toDataURL('image/webp', 0.85)
      if (src.length < 540000) return src
    }
    throw Error('图片过大，请缩小后重试')
  } finally {
    bitmap.close()
  }
}

function ImageControl({ model, set }: { model: Layer; set: (l: Layer) => void }) {
  const [message, say] = useState('')
  const [busy, working] = useState(false)
  const current = useRef({ model, set })
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  current.current = { model, set }
  async function upload(file: File) {
    working(true)
    say('')
    try {
      const src = await compress(file)
      if (live.current) current.current.set({ ...current.current.model, text: file.name, src })
    } catch (error) {
      say(
        error instanceof Error && error.name === 'Error' && error.message
          ? error.message
          : '无法读取图片，请换一张重试',
      )
    } finally {
      working(false)
    }
  }
  return (
    <div className="fp-block">
      <div className="fp-gallery">
        {Object.entries(images).map(([key, name]) => (
          <button
            key={key}
            title={name}
            disabled={busy}
            onClick={() => set({ ...model, src: imageURL(key), text: name })}
          >
            <img alt={name} src={imageURL(key)} />
          </button>
        ))}
      </div>
      <label className="fp-upload">
        <Upload size={15} />
        {busy ? '正在压缩…' : '上传本地图片'}
        <input
          type="file"
          disabled={busy}
          accept="image/jpeg,image/webp,image/png"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void upload(f)
            e.target.value = ''
          }}
        />
      </label>
      {message && <div role="alert">{message}</div>}
      <label className="fp-check">
        <input
          type="checkbox"
          checked={!!model.shade}
          onChange={(e) => set({ ...model, shade: e.target.checked })}
        />
        底部渐暗
      </label>
    </div>
  )
}
function PageControl({ design, wide, page, changePage, runPage }: PanelProps) {
  const pages = design.pages
  const index = pages.indexOf(page)
  const [name, setName] = useState(page.name)
  useEffect(() => setName(page.name), [page.id, page.name])
  function changeSize(p: Page) {
    changePage({ ...p, elements: p.elements.map((l) => bound(l, p)) })
  }
  return (
    <>
      <div className="fp-block">
        <label>
          页面名称
          <input
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={() => {
              const next = name.trim() || page.name
              setName(next)
              if (next !== page.name) runPage(page.id, { name: next, previous: page.name })
            }}
          />
        </label>
        <label>
          设备
          <select
            value={page.device}
            onChange={(e) => {
              const device = e.target.value as Device
              const [, width, height] = devices[device]
              changeSize({ ...page, device, width, height })
            }}
          >
            {Object.entries(devices).map(([key, [name, w, h]]) => (
              <option value={key} key={key}>
                {name}（{w} × {h}）
              </option>
            ))}
          </select>
        </label>
        <div className="fp-pair">
          <NumberField
            name="宽度"
            value={page.width}
            min={240}
            set={(width) => changeSize({ ...page, width })}
          />
          <NumberField
            name="高度"
            value={page.height}
            min={240}
            set={(height) => changeSize({ ...page, height })}
          />
        </div>

        <div className="fp-row">
          <button title="页面前移" disabled={!index} onClick={() => runPage(page.id, 'up')}>
            <ArrowUp size={16} />
          </button>
          <button
            title="页面后移"
            disabled={index === pages.length - 1}
            onClick={() => runPage(page.id, 'down')}
          >
            <ArrowDown size={16} />
          </button>
          <button
            title="复制页面"
            disabled={pages.length >= 50}
            onClick={() => runPage(page.id, 'duplicate')}
          >
            <Copy size={16} />
          </button>
          <button
            title="删除页面"
            className="fp-warn"
            disabled={pages.length < 2}
            onClick={() => runPage(page.id, 'delete')}
          >
            <Trash2 size={16} />
          </button>
        </div>
        {!wide && (
          <button className="fp-add" disabled={pages.length >= 50} onClick={() => runPage(page.id, 'insert')}>
            <Plus size={15} />
            新建页面
          </button>
        )}
      </div>
      {!wide && (
        <div className="fp-block">
          <strong>全部页面（{pages.length}）</strong>
          {pages.map((p, i) => (
            <PageRow
              page={p}
              run={runPage}
              count={pages.length}
              index={i}
              editable
              designing
              key={p.id}
              className={'fp-list' + (page === p ? ' is-current' : '')}
              onClick={() => runPage(p.id, 'open')}
            >
              <small>{i + 1}</small>
              <span>{p.name}</span>
              {p === page && <Check size={15} />}
            </PageRow>
          ))}
        </div>
      )}
    </>
  )
}

function LayerControl({ model, props }: { model: Layer; props: PanelProps }) {
  const { page, changePage, changeLayer, copy, remove } = props
  const l = { ...defaults[model.type], ...model }
  const text = ['text', 'button', 'input'].includes(l.type)
  const [showId, reference] = useState(false)
  const raised = shiftLayer(page, model.id, 1)
  const lowered = shiftLayer(page, model.id, -1)
  function set(patch: Partial<Layer>, group?: string) {
    changeLayer({ ...model, ...patch }, group)
  }
  return (
    <>
      <div className="fp-block">
        <div className="fp-row">
          <button title="图层 ID" aria-expanded={showId} onClick={() => reference(!showId)}>
            <Fingerprint size={16} />
          </button>
          <button title="上移一层" disabled={raised === page} onClick={() => changePage(raised)}>
            <ArrowUp size={16} />
          </button>
          <button title="下移一层" disabled={lowered === page} onClick={() => changePage(lowered)}>
            <ArrowDown size={16} />
          </button>
          <button title="复制图层" disabled={page.elements.length >= 300} onClick={copy}>
            <Copy size={16} />
          </button>
          <button title="删除图层" className="fp-warn" onClick={remove}>
            <Trash2 size={16} />
          </button>
        </div>
        {showId && (
          <div className="layer-reference">
            <code title={model.id}>{model.id}</code>
          </div>
        )}
        {l.type === 'icon' && <IconField icon={l.icon} change={(icon) => set({ icon })} />}
        <div className="fp-pair">
          <NumberField name="X" value={l.x} max={page.width - l.w} set={(x) => set({ x })} />
          <NumberField name="Y" value={l.y} max={page.height - l.h} set={(y) => set({ y })} />
          <NumberField name="宽度" value={l.w} min={1} max={page.width - l.x} set={(w) => set({ w })} />
          <NumberField name="高度" value={l.h} min={1} max={page.height - l.y} set={(h) => set({ h })} />
        </div>
        {l.type !== 'rect' && (
          <label>
            {text ? (l.type === 'input' ? '占位文字' : '文字内容') : '辅助说明'}
            <textarea
              maxLength={5000}
              value={l.text ?? ''}
              rows={text ? 3 : 1}
              onChange={(e) => set({ text: e.target.value }, 'text')}
            />
          </label>
        )}
        <JumpControl {...props} model={model} />
      </div>
      {l.type === 'image' && <ImageControl model={model} set={changeLayer} />}
      {l.type !== 'hotspot' && (
        <div className="fp-block">
          <div className="fp-pair">
            {(text || l.type === 'icon') && (
              <NumberField
                name={text ? '字号' : '图标大小'}
                value={l.size!}
                min={8}
                max={120}
                set={(size) => set({ size })}
              />
            )}
            <NumberField name="圆角" value={l.radius ?? 0} max={1500} set={(radius) => set({ radius })} />
            {text && (
              <>
                <NumberField
                  name="字重"
                  value={l.weight!}
                  min={100}
                  max={900}
                  set={(weight) => set({ weight })}
                />
                <label>
                  对齐
                  <select
                    value={l.align ?? 'left'}
                    onChange={(e) => set({ align: e.target.value as Layer['align'] })}
                  >
                    <option value="left">居左</option>
                    <option value="center">居中</option>
                    <option value="right">居右</option>
                  </select>
                </label>
              </>
            )}
          </div>
          {(text || l.type === 'icon') && (
            <ColorField name="前景色" value={l.color!} set={(color) => set({ color }, 'color')} />
          )}
          <ColorField name="背景色" value={l.bg ?? '#ffffff00'} set={(bg) => set({ bg }, 'bg')} />
          <button onClick={() => set({ bg: '#ffffff00' })}>设为透明背景</button>
        </div>
      )}
    </>
  )
}
export function Inspector(props: PanelProps) {
  const { page, selected, select, layers, setLayers, close } = props
  const { controls, setInteractions } = props
  const items = members(page, controls.ids)
  const special = items.length > 1 || !!selected?.hidden || !!selected?.locked
  // On an empty selection, surface any installed tools. Selecting a layer
  // opens its properties until a tool is deliberately activated.
  const [tools, setTools] = useState<boolean>()
  const showTools = !!props.extra && (tools ?? (!selected && !special)) && !layers && !props.interactions
  const interactions = props.interactions && !special
  function showInteractions(enabled: boolean) {
    setTools(false)
    setInteractions(enabled)
    setLayers(false)
  }
  return (
    <aside className="fp-inspector" aria-label="设计属性">
      <div className="fp-tabs">
        <button
          className={!showTools && !interactions && !layers && (special || selected) ? 'is-current' : ''}
          onClick={() => showInteractions(false)}
          aria-pressed={!!(!showTools && !interactions && !layers && (special || selected))}
          disabled={!selected && !special}
        >
          {special ? '选区' : '属性'}
        </button>
        <button
          className={interactions && !layers ? 'is-current' : ''}
          disabled={special}
          aria-pressed={interactions && !layers}
          onClick={() => showInteractions(true)}
        >
          交互
          {(props.preview.size > 0 ||
            selected?.behavior ||
            selected?.visibleWhen ||
            selected?.effect ||
            selected?.animation) && <i className="bi-dot" title="已设置交互" />}
        </button>
        {!props.wide && (
          <button
            className={layers ? 'is-current' : ''}
            aria-pressed={layers}
            onClick={() => {
              setTools(false)
              setLayers(true)
            }}
          >
            图层
          </button>
        )}
        <button
          className={!showTools && !interactions && !layers && !special && !selected ? 'is-current' : ''}
          aria-pressed={!showTools && !interactions && !layers && !special && !selected}
          onClick={() => {
            showInteractions(false)
            select()
          }}
        >
          页面
        </button>
        {props.extra && (
          <button
            type="button"
            className={showTools ? 'is-current' : ''}
            aria-pressed={showTools}
            onClick={() => {
              setInteractions(false)
              setLayers(false)
              setTools(true)
            }}
          >
            工具
          </button>
        )}
        <button title="收起属性" aria-label="收起属性" onClick={close}>
          <X size={16} />
        </button>
      </div>
      {interactions && !layers && !!props.design.machines?.length && <PreviewControl {...props} />}
      <div
        className="fp-inside"
        onFocusCapture={showTools ? () => setTools(true) : undefined}
        key={showTools ? 'tools' : [page.id, layers ? '' : selected?.id, layers, interactions].join(':')}
      >
        {showTools ? (
          props.extra
        ) : layers ? (
          <LayerList page={page} selected={selected} controls={controls} choose={props.reveal} />
        ) : special ? (
          <LayerTools items={items} controls={controls} close={() => select()} />
        ) : interactions ? (
          <BehaviorInspector {...props} />
        ) : selected ? (
          <LayerControl model={selected} props={props} />
        ) : (
          <PageControl {...props} />
        )}
      </div>
    </aside>
  )
}
