import { test } from 'node:test'
import assert from 'node:assert/strict'
import { libraryItems } from './projectLibrary.ts'

const projects = Object.freeze(
  [
    { id: '1', title: '出行 App', role: 'editor', status: 'review' },
    { id: '2', title: '图书馆', role: 'owner', status: 'draft', archived: false },
    { id: '3', title: '出行 H5', role: 'viewer', status: 'review', archived: true },
    { id: '4', title: '地图', role: 'commenter', status: 'approved' },
    { id: '5', title: '出行 APP', role: 'owner', status: 'review' },
    { id: '6', title: '图书馆', role: 'viewer', status: 'draft' },
    { id: '7', title: 'APP 旧版', role: 'owner', status: 'approved', archived: true },
  ].map((item) => Object.freeze(item)),
)

const ids = (tab, query = '') => libraryItems(projects, tab, query).map((item) => item.id)

test('the project library keeps server order and distinct projects with the same title', () => {
  assert.deepEqual(ids('all'), ['1', '2', '4', '5', '6'])
  assert.deepEqual(ids('all', '  图书馆  '), ['2', '6'])
  assert.deepEqual(ids('all', '   '), ids('all'))
  assert.deepEqual(libraryItems([], 'all', ''), [])
})

test('ownership, membership and review filters only show active projects', () => {
  assert.deepEqual(ids('owned'), ['2', '5'])
  assert.deepEqual(ids('joined'), ['1', '4', '6'])
  assert.deepEqual(ids('review'), ['1', '5'])
  assert.deepEqual(ids('archived'), ['3', '7'])
})

test('search stays within the current filter and ignores case and surrounding whitespace', () => {
  assert.deepEqual(ids('all', '  aPp '), ['1', '5'])
  assert.deepEqual(ids('joined', 'APP'), ['1'])
  assert.deepEqual(ids('owned', '出行'), ['5'])
  assert.deepEqual(ids('review', '馆'), [])
  assert.deepEqual(ids('archived', 'app'), ['7'])
  assert.deepEqual(ids('all', 'H5'), [])
})
