import { Portrait } from './Portrait'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { X, Copy, Check } from 'lucide-react'
import { edition } from '@edition'
import mark from '/mark.svg?raw'

const markSrc = 'data:image/svg+xml,' + encodeURIComponent(mark)

export function BrandMark({ size = 32 }: { size?: number }) {
  return <img src={markSrc} alt="" width={size} height={size} />
}

export function Logo() {
  return (
    <span className="brand">
      <BrandMark />
      {edition.name}
    </span>
  )
}
export function Loading() {
  return (
    <div className="loading" role="status" aria-label="正在载入" aria-busy="true">
      <div className="loading-shell" aria-hidden="true">
        <div />
        <div />
        <div />
      </div>
    </div>
  )
}
export function Avatar({ name, illustrated = false }: { name: string; illustrated?: boolean }) {
  const index = Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % 6
  return (
    <span className={'avatar av' + index} aria-hidden>
      {Array.from(name)[0]?.toUpperCase()}
      {illustrated && <Portrait name={name} />}
    </span>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
  required = false,
  footer,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  required?: boolean
  footer?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = ref.current!
    node.showModal()
    // Close while still connected so the browser can restore the opener's focus.
    return () => node.close()
  }, [])
  return (
    <dialog
      className={'modal' + (wide ? ' wide' : '')}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
        }
      }}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing || e.key !== 'Enter' || !(e.ctrlKey || e.metaKey))
          return
        if (e.target instanceof HTMLTextAreaElement && e.target.form) {
          e.preventDefault()
          e.target.form.requestSubmit()
        }
      }}
    >
      <div className="row modal-head">
        <h2 title={title}>{title}</h2>
        {!required && (
          <button type="button" className="icon soft" onClick={close} aria-label="关闭">
            <X size={18} />
          </button>
        )}
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </dialog>
  )
}
// Keep the decision in the current dialog. Escape returns to the trigger
// without closing the editor or losing draft changes.
export function ConfirmAction({
  label,
  question,
  confirm,
  disabled,
  danger = true,
  onConfirm,
}: {
  label: string
  question: string
  confirm: string
  disabled?: boolean
  danger?: boolean
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = () => {
    setAsking(false)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  if (!asking)
    return (
      <button
        type="button"
        className={danger ? 'soft danger' : 'primary'}
        disabled={disabled}
        ref={trigger}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    )
  return (
    <div
      className="confirm-action"
      role="group"
      aria-label={question}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
    >
      <span>{question}</span>
      <div className="actions">
        <button type="button" className="soft" autoFocus onClick={cancel}>
          取消
        </button>
        <button
          type="button"
          className={danger ? 'danger soft' : 'primary'}
          disabled={disabled}
          onClick={() => {
            setAsking(false)
            onConfirm()
          }}
        >
          {confirm}
        </button>
      </div>
    </div>
  )
}
export function CopyButton({ value, label = '复制' }: { value: string; label?: string }) {
  const [state, set] = useState('')
  return (
    <button
      type="button"
      className="soft"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set('已复制')
        } catch {
          set('请手动复制')
        }
        setTimeout(() => set(''), 2200)
      }}
    >
      {state === '已复制' ? <Check size={16} /> : <Copy size={16} />}
      {state || label}
    </button>
  )
}
export function Notice({ children }: { children: ReactNode }) {
  return children ? (
    <div className="notice" role="alert">
      {children}
    </div>
  ) : null
}
