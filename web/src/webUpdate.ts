// Compare only Vite's entry assets. Lazy chunks, the theme script and API data
// can change during a session without changing the running application.
export function webBuild(page: ParentNode) {
  const script = page.querySelector('script[type="module"][src]')?.getAttribute('src')
  const style = page.querySelector('link[rel="stylesheet"][href^="/assets/index-"]')?.getAttribute('href')
  if (!script || !/^\/assets\/index-[\w-]+\.js$/.test(script)) return ''
  if (!style || !/^\/assets\/index-[\w-]+\.css$/.test(style)) return ''
  return script + ' ' + style
}

export function buildChanged(current: string, latest: string) {
  return !!current && !!latest && current !== latest
}

export async function hasWebUpdate() {
  const running = webBuild(document)
  if (!running) return false
  try {
    const response = await fetch('/', {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
    })
    if (!response.ok || !response.headers.get('Content-Type')?.startsWith('text/html')) return false
    const latest = new DOMParser().parseFromString(await response.text(), 'text/html')
    return buildChanged(running, webBuild(latest))
  } catch {
    // A slow or offline version check must not prevent normal navigation.
    return false
  }
}

export function reloadOnce(
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => sessionStorage,
  reload: () => void = () => location.reload(),
  now = Date.now(),
) {
  // One guard per tab, even if different replicas return alternating builds.
  try {
    const key = 'forma:last-build-reload'
    const store = storage()
    const last = Number(store.getItem(key))
    if (last && Math.abs(now - last) < 60000) return false
    store.setItem(key, String(now))
  } catch {
    return false
  }
  reload()
  return true
}
