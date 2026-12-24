import test from 'node:test'
import assert from 'node:assert/strict'
import { checkExpression, evaluate, parseExpression, references, validIdentifier } from './expressions.ts'

const env = new Map(Object.entries({ qty: 3, name: '  山湖🌲 ', stage: '确认', enabled: true, count: 0 }))
const run = (source) => evaluate(source, env)

test('decimal arithmetic, precedence, strict scalar types and string concatenation', () => {
  assert.equal(run('1. + 2 * (qty + 1) - .5'), 8.5)
  assert.equal(run('10 - 5 - 3'), 2)
  assert.equal(run('-qty * +2 % 4'), -2)
  assert.equal(run('!false && stage == "确认" && qty >= 3 || false'), true)
  assert.equal(run('enabled ? count > 0 ? "再次" : "首次" : "不可用"'), '首次')
  assert.equal(run('trim(name) + " × " + qty + enabled'), '山湖🌲 × 3true')
  assert.equal(run(String.raw`'a\'b\t"c"\n'`), 'a\'b\t"c"\n')
  assert.equal(run('false !== enabled && stage === "确认"'), true)
  assert.equal(run('len(trim(name))'), 3)
  assert.equal(run('max(-1, min(qty, 9), 1)'), 3)
  assert.equal(run('min(qty)'), 3)
  assert.equal(run('round(1.005,2)'), 1.01)
  assert.equal(run('round(-1.005,2)'), -1.01)
  assert.equal(run('round(qty/4)'), 1)
  assert.equal(run('round(1/10000000,8)'), 1e-7)
})

test('type-checks and records all branches without executing lazy or arithmetic branches', () => {
  assert.equal(run('count != 0 && 1/count > 2'), false)
  assert.equal(run('count == 0 || 1/count > 2'), true)
  assert.equal(run('count == 0 ? 0 : 1/count'), 0)
  assert.equal(checkExpression('1 / 0', env), 'number')
  assert.equal(checkExpression('qty > count', env), 'boolean')
  assert.equal(checkExpression('stage + 1', env), 'string')
  assert.deepEqual(references('enabled ? trim(name) + qty : name + stage'), [
    'enabled',
    'name',
    'qty',
    'stage',
  ])
  for (const source of [
    'qty && true',
    '!1',
    'false && unknown',
    'enabled ? 1 : "1"',
    'stage < "z"',
    'qty == "3"',
    '-enabled',
    '1 + false',
    'len(2)',
    'max("1")',
  ]) {
    assert.throws(() => run(source), undefined, source)
  }
  assert.equal(evaluate('qty', new Map([['qty', '新值']])), '新值')
})

test('bounded grammar rejects invalid syntax, unsafe numbers and unsupported names', () => {
  for (const source of [
    '',
    '1e2',
    '1..2',
    '0x10',
    '1 = 1',
    '1;2',
    'name.trim()',
    'a[b]',
    '()',
    'len()',
    'max(1,)',
    'foo()',
    'abc => true',
    'true?a',
    'true?1:',
    '"oops',
    '"an\nunescaped newline"',
    String.raw`'\x61'`,
    'constructor',
    '__proto__',
    'prototype',
    '1/0',
    '1%0',
    'round(1,-1)',
    'round(1,1.1)',
    'round(1,11)',
    '9007199254740992',
    '9007199254740991 + 1',
    'max(' + Array(17).fill('1').join(',') + ')',
    '!'.repeat(33) + 'true',
    '('.repeat(33) + '1' + ')'.repeat(33),
    '1+'.repeat(100) + '1',
    '"' + '词'.repeat(499) + '"',
  ])
    assert.throws(() => run(source), undefined, source)
  assert.equal(run('!'.repeat(32) + 'true'), true)
  assert.equal(run('"' + '🌱'.repeat(498) + '"'), '🌱'.repeat(498))
  assert.throws(() => evaluate('name+name', new Map([['name', '汉'.repeat(2501)]])))
  assert.throws(() => evaluate('name', new Map([['name', Number.NaN]])))
  for (const id of [
    'true',
    'false',
    'constructor',
    'prototype',
    '__proto__',
    '1var',
    'bad-id',
    'a'.repeat(41),
  ])
    assert.equal(validIdentifier(id), false)
  assert.equal(validIdentifier('a'.repeat(40)), true)
  assert.deepEqual(parseExpression('len + len(name)').ids, ['len', 'name'])
})
