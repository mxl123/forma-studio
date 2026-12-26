import type { KeyboardEvent } from 'react'

export function navigateMenu(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  const nodes = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
  if (!nodes.length) return
  const current = nodes.findIndex((node) => node === document.activeElement)
  let index = current + (e.key === 'ArrowUp' ? -1 : 1)
  if (e.key === 'Home') index = 0
  if (e.key === 'End') index = nodes.length - 1
  nodes[(index + nodes.length) % nodes.length].focus()
}
