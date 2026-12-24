import type { Drop } from './rowSort.ts'
import { makePage, uid, type Design, type Page } from './protoData.ts'

export type PageChange =
  'insert' | 'duplicate' | 'up' | 'down' | 'delete' | Drop | { name: string; previous: string }
export type PageAction = PageChange | 'open' | 'play' | 'edit'
export type RunPage = (id: string, action: PageAction) => void

export function pageChangeAllowed(action: PageChange, index: number, count: number) {
  if (index < 0 || index >= count) return false
  switch (action) {
    case 'insert':
    case 'duplicate':
      return count < 50
    case 'up':
      return index > 0
    case 'down':
      return index < count - 1
    case 'delete':
      return count > 1
    default:
      return true
  }
}

// Resolve by stable ID in the full design. Visible positions can change while a
// filter is active or a collaborator reorders the page list.
export function changePages(design: Design, id: string, action: PageChange) {
  const pages = design.pages.slice()
  const index = pages.findIndex((p) => p.id === id)
  if (!pageChangeAllowed(action, index, pages.length)) return
  const page = pages[index]
  let focus = id
  switch (action) {
    case 'insert':
    case 'duplicate': {
      focus = uid()
      // Layer IDs are scoped to a page and are also default choice values.
      const created: Page =
        action === 'insert'
          ? makePage(page.device, focus)
          : {
              ...page,
              id: focus,
              name: Array.from(page.name).slice(0, 77).join('') + ' 副本',
              elements: page.elements.map((l) => (l.link === id ? { ...l, link: focus } : l)),
            }
      pages.splice(index + 1, 0, created)
      break
    }
    case 'delete': {
      pages.splice(index, 1)
      focus = pages[Math.min(index, pages.length - 1)].id
      pages.forEach((p, i) => {
        if (!p.elements.some((l) => l.link === id)) return
        pages[i] = {
          ...p,
          elements: p.elements.map((l) => {
            if (l.link !== id) return l
            const { link: _, ...rest } = l
            return rest
          }),
        }
      })
      break
    }
    case 'up':
    case 'down': {
      const other = index + (action === 'up' ? -1 : 1)
      pages[index] = pages[other]
      pages[other] = page
      break
    }
    default: {
      if ('target' in action) {
        if (id === action.target) return
        pages.splice(index, 1)
        const target = pages.findIndex((p) => p.id === action.target)
        if (target < 0) return
        const destination = target + (action.edge === 'after' ? 1 : 0)
        if (destination === index) return
        pages.splice(destination, 0, page)
        break
      }
      const name = action.name.trim()
      if (!name || name === page.name || page.name !== action.previous || Array.from(name).length > 80) return
      pages[index] = { ...page, name }
    }
  }
  return { design: { ...design, pages }, focus }
}
