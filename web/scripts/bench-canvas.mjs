// Run with Node 24+. Timings are local CPU measurements for size validation,
// not network time, server synchronization, DOM work or frame rate.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { canvasBytes } from '../src/canvasBytes.ts'

const original = (d) => new Blob([JSON.stringify(d)]).size
function design(pages, layers) {
  return {
    pages: Array.from({ length: pages }, (_, p) => ({
      id: 'p' + p,
      name: '项目评审 ' + p,
      width: 1440,
      height: 1080,
      device: 'web',
      elements: Array.from({ length: layers }, (_, l) => ({
        type: 'text',
        id: 'l' + l,
        x: (l % 10) * 144,
        y: Math.floor(l / 10) * 34,
        w: 144,
        h: 32,
        text: '待审批 · 产品方案与研发交付 ' + p + '-' + l,
        name: '版本评审',
        align: 'left',
        weight: 500,
        size: 16,
        color: '#333333',
      })),
    })),
  }
}

// Copy only the edited layer, page and lists, as the property inspector does.
function move(d, i) {
  const page = d.pages[i % d.pages.length]
  const layer = page.elements[i % page.elements.length]
  const elements = page.elements.map((l) => (l === layer ? { ...l, x: l.x < 100 ? l.x + 1 : l.x - 1 } : l))
  return { ...d, pages: d.pages.map((p) => (p === page ? { ...p, elements } : p)) }
}

function median(values) {
  values.sort((a, b) => a - b)
  return values[Math.floor(values.length / 2)]
}

function measure(base, fn, count) {
  let d = base
  let sink = 0
  const start = performance.now()
  for (let i = 0; i < count; i++) {
    const previous = d
    d = move(d, i)
    sink += fn(d, previous)
  }
  return { us: ((performance.now() - start) * 1000) / count, sink }
}

console.log(process.version, process.platform, process.arch)
for (const [pages, layers] of [[3, 35], [20, 200], [50, 300]]) {
  const a = []
  const b = []
  const coldA = []
  const coldB = []
  const count = Math.max(pages, Math.ceil(40000 / (pages * layers)))
  for (let round = 0; round < 9; round++) {
    const base = design(pages, layers)
    const before = performance.now()
    const bytes = original(base)
    const mid = performance.now()
    const result = canvasBytes(base)
    const after = performance.now()
    assert.equal(bytes, result)
    // Measure continuous edits after each page has been edited once.
    let warmed = base
    for (let i = 0; i < pages; i++) {
      warmed = move(warmed, i)
      canvasBytes(warmed)
    }
    assert.equal(original(warmed), canvasBytes(warmed))
    const baseline = measure(warmed, original, count)
    const candidate = measure(warmed, canvasBytes, count)
    assert.equal(baseline.sink, candidate.sink)
    if (round < 2) continue
    coldA.push((mid - before) * 1000)
    coldB.push((after - mid) * 1000)
    a.push(baseline.us)
    b.push(candidate.us)
  }
  console.log({
    pages,
    layersPerPage: layers,
    bytes: original(design(pages, layers)),
    editsPerRound: count,
    coldBaselineUs: median(coldA).toFixed(2),
    coldCandidateUs: median(coldB).toFixed(2),
    editBaselineUs: median(a).toFixed(2),
    editCandidateUs: median(b).toFixed(2),
    factor: (median(a) / median(b)).toFixed(1),
  })
}
