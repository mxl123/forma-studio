import { useEffect, useState } from 'react'

// Read the rendered Markdown so headings inside fenced code never appear
// in the outline, and identical headings can still be navigated separately.
export function DocOutline({ view, onSelect }: { view: HTMLElement; onSelect: () => void }) {
  const [nodes, setNodes] = useState<HTMLElement[]>([])
  const [active, setActive] = useState(0)
  useEffect(() => {
    let headings: HTMLElement[] = []
    let frame = 0
    function update() {
      frame = 0
      let current = 0
      const top = view.getBoundingClientRect().top + 64
      const reachedEnd = view.scrollTop > 0 && view.scrollTop + view.clientHeight >= view.scrollHeight - 1
      for (let i = 0; i < headings.length; i++) {
        if (!reachedEnd && headings[i].getBoundingClientRect().top > top) break
        current = i
      }
      setActive(current)
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    function scan() {
      headings = Array.from(view.querySelectorAll<HTMLElement>('.markdown :is(h1,h2,h3)'))
      setNodes(headings)
      schedule()
    }
    const changes = new MutationObserver(scan)
    changes.observe(view, { childList: true, subtree: true, characterData: true })
    view.addEventListener('scroll', schedule, { passive: true })
    view.addEventListener('load', schedule, true)
    scan()
    return () => {
      changes.disconnect()
      view.removeEventListener('scroll', schedule)
      view.removeEventListener('load', schedule, true)
      cancelAnimationFrame(frame)
    }
  }, [view])
  if (!nodes.length) return null
  return (
    <nav className="doc-outline" aria-label="文档目录">
      <h3>目录</h3>
      {nodes.map((heading, i) => (
        <button
          type="button"
          key={i}
          className={'depth-' + heading.tagName}
          aria-current={active === i ? 'location' : undefined}
          title={heading.textContent || ''}
          onClick={() => {
            onSelect()
            heading.scrollIntoView({
              block: 'start',
              behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
            })
          }}
        >
          <span className="truncate">{heading.textContent || '未命名章节'}</span>
        </button>
      ))}
    </nav>
  )
}
