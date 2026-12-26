import { test } from 'node:test'
import assert from 'node:assert/strict'
import { figmaGuide, figmaURL, guideSummary, guideChange } from './designGuide.ts'
import { conflictLabel, mergeCanvas } from './canvasMerge.ts'
import { canvasBytes } from './canvasBytes.ts'

test('Figma links retain only stable file, node and version identifiers', () => {
  const expected = { kind: 'figma', fileKey: 'Abc000Def', nodeId: '11-27', versionId: '820100520089100308' }
  for (const url of [
    'https://figma.com/file/Abc000Def/Old?node-id=11%3A27&version-id=820100520089100308&t=SECRET#frag',
    'https://www.figma.com/design/Abc000Def/New?version-id=820100520089100308&node-id=11-27&token=SECRET',
  ]) {
    assert.deepEqual(figmaGuide(url), expected)
  }
  assert.equal(
    figmaURL(expected),
    'https://www.figma.com/design/Abc000Def/Design?node-id=11-27&version-id=820100520089100308',
  )
  assert.match(guideSummary(figmaGuide('https://www.figma.com/design/Abc000Def')), /跟随/)
  assert.match(guideSummary(expected), /指定版本/)
})
test('links with non-Figma origins, invalid nodes or ambiguous versions are rejected', () => {
  for (const url of [
    'http://figma.com/design/Abc000Def',
    'https://www.figma.com.other.test/design/Abc000Def',
    'https://admin@www.figma.com/design/Abc000Def',
    'javascript:alert(1)',
    'https://www.figma.com/proto/Abc000Def',
    'https://www.figma.com/design/%2Fexample',
    'https://figma.com/design/Abc000Def?version-id=',
    'https://figma.com/design/Abc000Def?version-id=1&version-id=2',
    'https://figma.com/design/Abc000Def?node-id=bad',
  ])
    assert.equal(figmaGuide(url), undefined, url)
  assert.equal(figmaURL({ fileKey: '../other' }), '')
})
test('independent artwork edits retain the design guide, conflicting file choices stay atomic', () => {
  const pages = [{ id: 'p1', device: 'app', name: '首页', width: 390, height: 844, elements: [] }]
  const base = { pages, guide: { kind: 'figma', fileKey: 'Abc000Def', nodeId: '1-2' } }
  const mine = { pages, guide: { ...base.guide, fileKey: 'Xyz000Def' } }
  const team = { pages, guide: { ...base.guide, nodeId: '2-19' } }
  const conflict = mergeCanvas(base, mine, team)
  assert.equal(conflict.conflicts[0].path, '/guide')
  assert.equal(conflictLabel('/guide', base), '开发用的设计稿')
  assert.deepEqual(mergeCanvas(base, mine, team, 'team').design, team)
  const ui = { ...base, guide: { kind: 'ui', sourceVersion: 2 } }
  const rename = { ...base, pages: [{ ...pages[0], name: '主页' }] }
  assert.deepEqual(mergeCanvas(base, ui, rename).design, { ...rename, guide: ui.guide })
  assert.equal(canvasBytes(ui), Buffer.byteLength(JSON.stringify(ui)))
})

test('version history distinguishes two pinned files and changes within the same Figma file', () => {
  const a = { kind: 'figma', fileKey: 'FileA12', nodeId: '12-3', versionId: '973' }
  assert.equal(guideChange(a, { ...a }), '')
  assert.equal(guideChange(a, { ...a, fileKey: 'FileB89' }), '更换 Figma 文件')
  assert.match(guideChange(a, { ...a, nodeId: '14-5' }), /12-3.*14-5/)
  assert.match(guideChange(a, { ...a, versionId: '984' }), /973.*984/)
  assert.match(guideChange(a, { ...a, versionId: undefined }), /973.*跟随更新/)
  assert.equal(guideChange(), '')
  assert.match(guideChange(undefined, { kind: 'ui', sourceVersion: 2 }), /UI 稿.*v2/)
})
