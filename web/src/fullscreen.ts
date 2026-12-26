// Use capability checks. Some iPhone browsers only fullscreen videos.
type WebKitDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitFullscreenEnabled?: boolean
  webkitExitFullscreen?: () => Promise<void> | void
}
type WebKitElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
export function fullscreenElement(doc: WebKitDocument) {
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
}

export function autoPresent(win: Window) {
  const touch = win.navigator.maxTouchPoints > 0 || win.matchMedia('(pointer: coarse)').matches
  return touch && win.matchMedia('(max-width: 1366px)').matches
}
export function installed(win: Window) {
  return (
    (win.navigator as Navigator & { standalone?: boolean }).standalone === true ||
    win.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  )
}

export function fullscreenRequest(element: WebKitElement) {
  const doc: WebKitDocument = element.ownerDocument
  if (typeof element.requestFullscreen === 'function' && doc.fullscreenEnabled !== false)
    return () => element.requestFullscreen({ navigationUI: 'hide' })
  if (typeof element.webkitRequestFullscreen === 'function' && doc.webkitFullscreenEnabled !== false)
    return element.webkitRequestFullscreen.bind(element)
}

// Invoke during the tap. Waiting for a render or a network request can lose
// transient activation. The browser may still keep system navigation visible.
export async function requestScreen(element: WebKitElement) {
  const doc: WebKitDocument = element.ownerDocument
  if (fullscreenElement(doc) === element) return true
  try {
    const ask = fullscreenRequest(element)
    if (!ask) return false
    await ask()
  } catch {
    return false
  }
  // Old WebKit returns void. The change event is authoritative in that case.
  return fullscreenElement(doc) === element
}

export async function exitScreen(element: HTMLElement) {
  const doc: WebKitDocument = element.ownerDocument
  if (fullscreenElement(doc) !== element) return true
  try {
    if (doc.exitFullscreen) await doc.exitFullscreen()
    else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen()
    else return false
    return true
  } catch {
    return false
  }
}
