import { collectFiles } from './assets'
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  ChevronUp,
  KeyRound,
  LogOut,
  LockKeyhole,
  Monitor,
  Smartphone,
  TabletSmartphone,
  Map,
  LayoutTemplate,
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
import { navigateMenu } from './menuKeys'
import { Avatar, Modal, Notice } from './ui'

export type AuthProps = {
  done: (u: User) => void
  signup: boolean
  reauth?: User
  initialConfig?: AppConfig | null
}

export function Auth({ done, signup, reauth, initialConfig = null }: AuthProps) {
  const [reg, setReg] = useState(signup)
  const [code, setCode] = useState(!!initialConfig?.registrationCode)
  const [config, setConfig] = useState(initialConfig)
  const [error, setError] = useState('')
  const [loading, set] = useState(false)
  const AuthMethodsSlot = edition.slots.authMethods
  useEffect(() => {
    if (initialConfig) return
    api<AppConfig>('/config')
      .then((c) => {
        setConfig(c)
        setCode(c.registrationCode)
      })
      .catch(() => setCode(true))
  }, [initialConfig])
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
  const [mode, setMode] = useState<'blank' | 'template' | 'import'>(example ? 'template' : 'blank')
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
    const device = data?.kind ?? kind
    const size = { app: [390, 844], h5: [390, 760], web: [1280, 820] }[device]
    try {
      const name = title.trim()
      const design =
        data?.design ??
        (mode === 'template'
          ? makePrototype(device)
          : {
              pages: [{ id: 'home', name: '首页', device, width: size[0], height: size[1], elements: [] }],
            })
      const document =
        data?.document ??
        (mode === 'template' && kind === 'app'
          ? sampleDoc.replace(/^# .*/, '# ' + name)
          : initialDoc(name))
      const files = mode === 'import' ? source?.files : data ? await collectFiles(data) : undefined
      // The copy gets its own history, beginning at v1.
      const copy = design.guide?.kind === 'ui' ? { ...design, guide: { kind: 'ui' } } : design
      done(await api<Detail>('/projects', { title: name, kind: device, document, design: copy, files }))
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
        {(['blank', 'template', 'import'] as const).map((m, i) => (
          <button
            type="button"
            key={m}
            className={mode === m ? 'on' : ''}
            onClick={() => {
              setMode(m)
              setError('')
            }}
          >
            {m === 'import' ? <Upload /> : i ? <Map /> : <LayoutTemplate />}
            {['空白项目', example ? '当前示例' : '旅行模板', '导入'][i]}
          </button>
        ))}
      </div>
      {mode === 'import' ? (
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

export function AccountMenu({
  name,
  sidebar = false,
  triggerLabel,
  children,
  password,
  logout,
}: {
  name: string
  sidebar?: boolean
  triggerLabel?: string
  children?: ReactNode
  password: () => void
  logout: () => void
}) {
  const id = useId()
  const label = triggerLabel || name
  return (
    <>
      <button
        type="button"
        className={sidebar ? 'account' : 'ph-user bare'}
        title={label}
        aria-label={'我的账号 · ' + label}
        aria-haspopup="menu"
        popoverTarget={id}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.click()
          }
        }}
      >
        <Avatar name={name} />
        {!sidebar && triggerLabel && <small>{triggerLabel}</small>}
        {sidebar && (
          <>
            <span className="truncate">{label}</span>
            <ChevronUp />
          </>
        )}
      </button>
      <div
        id={id}
        className="account-menu"
        popover="auto"
        role="menu"
        aria-label="我的账号"
        onToggle={(e) => {
          if (e.newState === 'open')
            e.currentTarget.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab') e.currentTarget.hidePopover()
          else navigateMenu(e)
        }}
        onClickCapture={(e) => {
          if ((e.target as Element).closest('button')) e.currentTarget.hidePopover()
        }}
      >
        <div
          className="account-name"
          title={sidebar ? '把用户名提供给项目负责人，即可受邀加入其他项目。' : name}
        >
          {name}
        </div>
        {children}
        <button type="button" role="menuitem" tabIndex={-1} onClick={password}>
          <KeyRound />
          修改密码
        </button>
        <button type="button" role="menuitem" tabIndex={-1} className="danger" onClick={logout}>
          <LogOut />
          退出登录
        </button>
      </div>
    </>
  )
}

export function PasswordDialog({ close }: { close: () => void }) {
  return (
    <Modal title="修改密码" close={close}>
      <Password
        done={() => {
          close()
          window.dispatchEvent(new Event('forma:reauth'))
        }}
      />
    </Modal>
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
