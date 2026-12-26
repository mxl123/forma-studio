import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Bundle only the read-only player. It must work from file:// with no server,
// module loader, stylesheet requests or network access.
export async function playerAssets() {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('./Player.tsx', import.meta.url))],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    minify: true,
    legalComments: 'eof',
    define: { 'process.env.NODE_ENV': '"production"' },
    outfile: 'player.js',
    write: false,
    metafile: true,
  })
  const js = bundle.outputFiles.find((f) => f.path.endsWith('.js')).text
  const css = bundle.outputFiles.find((f) => f.path.endsWith('.css')).text
  if (bundle.outputFiles.length !== 2 || /<\/script/i.test(js) || /<\/style/i.test(css))
    throw Error('The offline player must be safe to inline')
  const hash = createHash('sha256').update(js).digest('base64')
  return { assets: { js, css, hash }, inputs: Object.keys(bundle.metafile.inputs) }
}

export function playerBundle() {
  const name = 'virtual:forma-player'
  return {
    name: 'forma-offline-player',
    resolveId(id) {
      if (id === name) return '\0' + name
    },
    async load(id) {
      if (id !== '\0' + name) return
      const { assets, inputs } = await playerAssets()
      for (const file of inputs) if (!file.includes('node_modules/')) this.addWatchFile(resolve(file))
      return 'export default ' + JSON.stringify(assets)
    },
  }
}
