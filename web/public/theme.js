// Run before the app bundle so saved preferences apply on the first paint.
;(() => {
  const key = 'forma:theme'
  const root = document.documentElement.dataset
  const system = window.matchMedia('(prefers-color-scheme: dark)')
  function apply(value) {
    const mode = value === 'system' || value === 'light' ? value : 'dark'
    root.appearance = mode
    root.theme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
  }
  function load() {
    let value
    try {
      value = localStorage.getItem(key)
    } catch {}
    apply(value)
  }
  load()
  system.addEventListener('change', () => apply(root.appearance))
  window.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) load()
  })
  window.addEventListener(key, (event) => {
    apply(event.detail)
    try {
      localStorage.setItem(key, root.appearance)
    } catch {}
  })
})()
