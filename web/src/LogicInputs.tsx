import { createContext, useContext, useId } from 'react'
import { X } from 'lucide-react'
import { evaluate, checkExpression } from './expressions'
import { putPair, type Pairs } from './logicEditorModel'
import type { Design, Effect, Layer, Scalar } from './protoData'

export type EditorTab = 'layer' | 'variables' | 'machines' | 'request'
type Context = {
  design: Design
  update: (d: Design) => void
  values: ReadonlyMap<string, Scalar>
  tab: (tab: EditorTab) => void
  pageId: string
  layer?: Layer
  patch: (fields: Partial<Effect>) => void
}
export const EditorContext = createContext<Context | null>(null)
export const useEditor = () => useContext(EditorContext)!

type ValueKind = 'number' | 'string' | 'boolean'
export const types = { number: '数值', string: '文字', boolean: '开关' }
export const kindOf = (value: Scalar) => typeof value as ValueKind

function preview(value: string, values: Context['values'], expected?: ValueKind) {
  if (!value) return
  try {
    const kind = checkExpression(value, values)
    if (expected && expected !== kind) return <small role="alert">这里需要{types[expected]}类型的结果</small>
  } catch (e) {
    return <small role="alert">{e instanceof Error ? e.message : '请检查表达式'}</small>
  }
  try {
    const result = evaluate(value, values)
    return (
      <small>
        初始预览　
        {result === ''
          ? '空文字'
          : result === true
            ? '是'
            : result === false
              ? '否'
              : String(result).slice(0, 100)}
      </small>
    )
  } catch (e) {
    return <small>当前初值无法预览。{e instanceof Error ? e.message : ''}</small>
  }
}

type ExprProps = {
  name: string
  value?: string
  set: (value: string) => void
  placeholder?: string
  expected?: ValueKind
}
export function Expr({ name, value = '', set, placeholder, expected }: ExprProps) {
  const { design, values } = useEditor()
  const field = useId()
  const vars = design.variables ?? []
  const checks = expected === 'boolean'
  const source = vars.filter((v) => !expected || kindOf(v.initial) === expected)
  return (
    <div className="fx-expr">
      <label htmlFor={field}>{name}</label>
      <div className="fx-line">
        <input
          id={field}
          autoComplete="off"
          spellCheck={false}
          maxLength={500}
          aria-label={name}
          placeholder={placeholder ?? '输入表达式或选择预设'}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        <select
          aria-label={name + '预设'}
          value=""
          onChange={(e) => {
            if (e.target.value) set(e.target.value)
          }}
        >
          <option value="">用预设</option>
          {!!source.length && (
            <optgroup label="读取变量">
              {source.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.id}
                </option>
              ))}
            </optgroup>
          )}
          {checks && !!vars.length && (
            <optgroup label="常用条件">
              {vars.map((v) => (
                <option
                  key={v.id}
                  value={
                    typeof v.initial === 'string'
                      ? 'len(trim(' + v.id + ')) > 0'
                      : typeof v.initial === 'boolean'
                        ? '!' + v.id
                        : v.id + ' > 0'
                  }
                >
                  {v.name}
                  {typeof v.initial === 'string'
                    ? '不为空'
                    : typeof v.initial === 'boolean'
                      ? '为关'
                      : '大于零'}
                </option>
              ))}
            </optgroup>
          )}
          {design.machines?.map((m) => (
            <optgroup key={m.id} label={m.name}>
              {!checks && expected !== 'number' && <option value={m.id}>当前状态</option>}
              {(!expected || checks) &&
                m.states.map((state, i) => (
                  <option key={i} value={m.id + " == '" + state + "'"}>
                    处于「{state}」
                  </option>
                ))}
            </optgroup>
          ))}
          {expected === 'number' && (
            <optgroup label="数值计算">
              {source.map((v) => (
                <option key={v.id} value={v.id + ' + 1'}>
                  {v.name}加一
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="常量">
            {(!expected || checks) && (
              <>
                <option value="true">是</option>
                <option value="false">否</option>
              </>
            )}
            {(!expected || expected === 'number') && <option value="0">零</option>}
            {(!expected || expected === 'string') && <option value="''">空文字</option>}
          </optgroup>
        </select>
      </div>
      {preview(value, values, expected)}
    </div>
  )
}

type PairProps = { pairs?: Pairs; set: (pairs?: Pairs) => void; response?: boolean; exclude?: string }
export function Assignments({ pairs = {}, set, response = false, exclude }: PairProps) {
  const { design, tab } = useEditor()
  const vars = design.variables ?? []
  const remaining = vars.filter((v) => v.id !== exclude && !Object.hasOwn(pairs, v.id))
  const names = Object.keys(pairs)
  const heading = response ? '响应写入' : '变量赋值'
  return (
    <div className="fx-stack">
      <div className="fx-line">
        <b>{heading}</b>
        {remaining.length ? (
          <select
            aria-label={heading + '添加变量'}
            value=""
            disabled={names.length >= 32}
            onChange={(e) => {
              const id = e.target.value
              if (id) set(putPair(pairs, id, response ? '' : id))
            }}
          >
            <option value="">＋ 选择变量</option>
            {remaining.map((v) => (
              <option value={v.id} key={v.id}>
                {v.name} · {v.id}
              </option>
            ))}
          </select>
        ) : (
          <button className="fx-soft" onClick={() => tab('variables')}>
            新建变量
          </button>
        )}
      </div>
      {names.map((id) => {
        const v = vars.find((item) => item.id === id)
        const label = v ? v.name + ' · ' + id : id
        return (
          <div key={id} className="fx-assignment">
            {response ? (
              <label>
                {label}
                <input
                  placeholder="例 items.0.title"
                  maxLength={256}
                  value={pairs[id]}
                  onChange={(e) => set(putPair(pairs, id, e.target.value))}
                />
              </label>
            ) : (
              <Expr
                name={label}
                expected={v ? kindOf(v.initial) : undefined}
                value={pairs[id]}
                set={(value) => set(putPair(pairs, id, value))}
              />
            )}
            <button title={'移除' + label} onClick={() => set(putPair(pairs, id))}>
              <X size={15} />
            </button>
          </div>
        )
      })}
      <small>
        {response
          ? '填写返回字段的路径。数组第一项用 0，例如 items.0.title。'
          : '为同一次操作设置新值。文字需加引号，数值可用加减乘除。'}
      </small>
    </div>
  )
}
