import { Portrait } from './Portrait'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, Copy, Check } from 'lucide-react'
import { edition } from '@edition'

export function Logo() {
  return (
    <span className="brand">
      <img src="/mark.svg" alt="" width={32} height={32} />
      {edition.name}
    </span>
  )
}
export function Loading() {
  return (
    <div className="loading" role="status" aria-label="正在载入" aria-busy="true">
      <div className="loading-shell" aria-hidden="true">
        <div /><div /><div />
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
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  required?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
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
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="modal-body">
        <div className="row modal-head">
          <h2>{title}</h2>
          {!required && (
            <button className="icon soft" onClick={close} aria-label="关闭">
              <X size={18} />
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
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
