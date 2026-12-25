import { collectFiles } from './assets'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  LockKeyhole,
  Monitor,
  Smartphone,
  TabletSmartphone,
  Map,
  LayoutTemplate,
  ListChecks,
  Upload,
} from 'lucide-react'
import {
  api,
  kinds,
  initialDoc,
  message,
  sampleDoc,
  type AppConfig,
  type Kind,
  type Detail,
  type User,
} from './core'
import { edition } from '@edition'
import { makePrototype } from './protoData'
import { interestDesign, interestDoc, interestTitle } from './interest'
import { Notice } from './ui'

export type AuthProps = { done: (u: User) => void; signup: boolean; reauth?: User }

export function Auth({ done, signup, reauth }: AuthProps) {
  const [reg, setReg] = useState(signup)
  const [code, setCode] = useState(false)
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [error, setError] = useState('')
  const [loading, set] = useState(false)
  const AuthMethodsSlot = edition.slots.authMethods
  useEffect(() => {
    api<AppConfig>('/config')
      .then((c) => {
        setConfig(c)
        setCode(c.registrationCode)
      })
      .catch(() => setCode(true))
  }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (loading) return
    set(true)
    setError('')
    try {
      done(await api<User>(reg ? '/register' : '/login', Object.fromEntries(new FormData(e.currentTarget))))
    } catch (err) {
      setError(message(err))
    } finally {
      set(false)
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      {reauth ? (
        <p className="muted">登录已失效或账号已切换。请使用原账号重新登录，继续本页的工作。</p>
      ) : (
        <div className="seg">
          {[false, true].map((b) => (
            <button
              key={String(b)}
              className={b === reg ? 'on' : ''}
              type="button"
              onClick={() => {
                setReg(b)
                setError('')
              }}
            >
              {b ? '注册账号' : '登录'}
            </button>
          ))}
        </div>
      )}
      <label>
        用户名
        <input
          defaultValue={reauth?.name}
          readOnly={!!reauth}
          autoFocus={!reauth}
          name="name"
          required
          autoComplete="username"
          maxLength={32}
          minLength={2}
          placeholder="汉字、字母、数字、下划线或短横线"
        />
      </label>
      <label>
        密码
        <input
          name="password"
          autoFocus={!!reauth}
          required
          type="password"
          autoComplete={reg ? 'new-password' : 'current-password'}
          placeholder="10 至 72 字节"
        />
      </label>
      {reg && code && (
        <label>
          团队注册码
          <input name="code" type="password" autoComplete="off" required placeholder="由部署管理员提供" />
        </label>
      )}
      <Notice>{error}</Notice>
      <button disabled={loading} className="primary large">
        {reg ? '创建账号' : '进入工作空间'}
        <ArrowRight size={17} />
      </button>
      {AuthMethodsSlot && <AuthMethodsSlot mode={reg ? 'signup' : 'login'} reauth={reauth} config={config} done={done} />}
      {!reauth && (
        <p className="muted tip">
          <LockKeyhole size={16} />
          新项目默认仅自己可见。示例批注不会带入工作空间。
        </p>
      )}
    </form>
  )
}
const devices = { app: Smartphone, h5: TabletSmartphone, web: Monitor }
export function Create({ done, example }: { done: (d: Detail) => void; example?: Detail }) {
  const [kind, setKind] = useState<Kind>(example?.kind ?? 'app')
  const [title, setTitle] = useState(example?.title ?? '')
  const [mode, setMode] = useState<'blank' | 'template' | 'interest' | 'import'>(
    example ? 'template' : 'blank',
  )
  const [source, setSource] = useState<Detail & { files?: Record<string, string> }>()
  const [error, setError] = useState('')
  const [busy, set] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    set(true)
    setError('')
    const data = mode === 'import' ? source : mode === 'template' ? example : undefined
    if (mode === 'import' && !source) {
      setError('请先选择交付文件')
      set(false)
      return
    }
    const device = mode === 'interest' ? 'app' : (data?.kind ?? kind)
    const size = { app: [390, 844], h5: [390, 760], web: [1280, 820] }[device]
    try {
      const name = title.trim()
      const design =
        data?.design ??
        (mode === 'interest'
          ? interestDesign()
          : mode === 'template'
            ? makePrototype(device)
            : {
                pages: [{ id: 'home', name: '首页', device, width: size[0], height: size[1], elements: [] }],
              })
      const document =
        data?.document ??
        (mode === 'interest'
          ? interestDoc.replace(/^# .*/, () => '# ' + name)
          : mode === 'template' && kind === 'app'
            ? sampleDoc.replace(/^# .*/, '# ' + name)
            : initialDoc(name))
      const files = mode === 'import' ? source?.files : data ? await collectFiles(data) : undefined
      done(await api<Detail>('/projects', { title: name, kind: device, document, design, files }))
    } catch (err) {
      setError(message(err))
    } finally {
      set(false)
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <label>
        项目名称
        <input
          autoFocus
          placeholder="例如，团队协作 2.0"
          maxLength={100}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
      </label>
      <div className="seg create-types">
        {(['blank', 'template', 'interest', 'import'] as const).map((m, i) => (
          <button
            type="button"
            key={m}
            className={mode === m ? 'on' : ''}
            onClick={() => {
              setMode(m)
              setError('')
              if (m === 'interest' && !title.trim()) setTitle(interestTitle)
              else if (mode === 'interest' && title === interestTitle) setTitle('')
            }}
          >
            {m === 'interest' ? (
              <ListChecks />
            ) : m === 'import' ? (
              <Upload />
            ) : i ? (
              <Map />
            ) : (
              <LayoutTemplate />
            )}
            {['空白项目', example ? '当前示例' : '旅行模板', '交互示例', '导入'][i]}
          </button>
        ))}
      </div>
      {mode === 'interest' ? (
        <p className="muted">两张 App 画板。试选兴趣标签，检查 3 至 5 项限制，保存后跨页查看结果。</p>
      ) : mode === 'import' ? (
        <label>
          Forma 交付文件
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              setSource(undefined)
              if (!file) return
              try {
                if (file.size > 8 * 1024 * 1024) throw Error()
                const obj = JSON.parse(await file.text())
                if (
                  !obj.design?.pages ||
                  typeof obj.document !== 'string' ||
                  typeof obj.title !== 'string' ||
                  !(obj.kind in kinds)
                )
                  throw Error()
                setTitle(obj.title)
                setSource(obj)
                setError('')
              } catch {
                setError('请选择 8 MiB 以内的 Forma 项目 JSON 文件')
              }
            }}
          />
        </label>
      ) : (
        (!example || mode === 'blank') && (
          <div className="device-options">
            {Object.entries(kinds).map(([k, v]) => {
              const Icon = devices[k as Kind]
              return (
                <button
                  key={k}
                  type="button"
                  className={kind === k ? 'selected' : ''}
                  onClick={() => setKind(k as Kind)}
                >
                  <Icon size={26} />
                  {v}
                </button>
              )
            })}
          </div>
        )
      )}
      <p className="muted tip">
        <LockKeyhole size={16} />
        创建后仅你可见，可随时在「分享」中添加成员。
      </p>
      <Notice>{error}</Notice>
      <button disabled={!title.trim() || busy} className="primary large">
        创建项目
      </button>
    </form>
  )
}

export function Password({ done }: { done: () => void }) {
  const [error, warn] = useState('')
  const [busy, set] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    if (data.get('newPassword') !== data.get('confirm')) {
      warn('两次输入的新密码不一致')
      return
    }
    data.delete('confirm')
    set(true)
    warn('')
    try {
      await api('/password', Object.fromEntries(data))
      done()
    } catch (e) {
      warn(message(e))
    } finally {
      set(false)
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted">
        修改后所有设备都需要重新登录，个人 MCP 令牌将全部撤销。已创建的只读链接仍然有效。
      </p>
      <label>
        当前密码
        <input type="password" name="currentPassword" autoComplete="current-password" required />
      </label>
      <label>
        新密码
        <input
          type="password"
          name="newPassword"
          autoComplete="new-password"
          placeholder="10 至 72 字节"
          required
        />
      </label>
      <label>
        确认新密码
        <input type="password" name="confirm" autoComplete="new-password" required />
      </label>
      <Notice>{error}</Notice>
      <button className="primary" disabled={busy}>
        更新密码并重新登录
      </button>
    </form>
  )
}
