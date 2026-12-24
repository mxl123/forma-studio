import type { Scalar } from './protoData'

type Values = ReadonlyMap<string, Scalar>
type Kind = 'string' | 'boolean' | 'number'
type Node =
  | { kind: 'literal'; value: Scalar }
  | { kind: 'name'; id: string }
  | { kind: 'apply'; op: string; args: Node[] }
export type Expression = { root: Node; ids: string[] }
type Token = { raw: string; value?: Scalar }

const reserved = new Set(['true', 'false', '__proto__', 'constructor', 'prototype'])
export function validIdentifier(id: string) {
  return typeof id === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(id) && !reserved.has(id)
}
export function validScalar(value: unknown): value is Scalar {
  if (typeof value === 'string')
    return value.length <= 5000 || (value.length <= 10000 && [...value].length <= 5000)
  if (typeof value === 'boolean') return true
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
}
function bounded(value: Scalar): Scalar {
  if (!validScalar(value)) throw Error(typeof value === 'string' ? '文字超过 5000 字' : '数值超出有效范围')
  return value
}

const escapes = new Map([
  ['n', '\n'],
  ['t', '\t'],
  ['r', '\r'],
  ['\\', '\\'],
  ["'", "'"],
  ['"', '"'],
])
const number = /^(?:\d+(?:\.\d*)?|\.\d+)/
const symbol = /^(?:[A-Za-z_]\w*|===|!==|==|!=|<=|>=|&&|\|\||[!+*/%<>()?:,\-])/
function tokens(source: string) {
  if (!source.trim()) throw Error('请输入表达式')
  if (source.length > 1000 || [...source].length > 500) throw Error('表达式最多 500 字')
  const list: Token[] = []
  let pos = 0
  while (pos < source.length) {
    const first = source[pos]
    if (/\s/.test(first)) {
      pos++
      continue
    }
    if (list.length >= 200) throw Error('表达式最多 200 个词元')
    if (first === '"' || first === "'") {
      let text = ''
      const start = pos++
      while (pos < source.length && source[pos] !== first) {
        const char = source[pos++]
        if (char === '\\') {
          const decoded = escapes.get(source[pos++])
          if (decoded === undefined) throw Error('不支持的转义字符')
          text += decoded
        } else {
          if (char.charCodeAt(0) < 32) throw Error('字符串中的换行或制表符需要转义')
          text += char
        }
      }
      if (pos === source.length) throw Error('字符串缺少结束引号')
      list.push({ raw: source.slice(start, ++pos), value: text })
      continue
    }
    const rest = source.slice(pos)
    const digits = number.exec(rest)?.[0]
    const raw = digits || symbol.exec(rest)?.[0]
    if (!raw) throw Error('表达式包含不支持的字符「' + first + '」')
    list.push(digits ? { raw, value: bounded(Number(digits)) } : { raw })
    pos += raw.length
  }
  list.push({ raw: '' })
  return list
}

const precedence = new Map([
  ['||', 1],
  ['&&', 2],
  ['==', 3],
  ['!=', 3],
  ['===', 3],
  ['!==', 3],
  ['<', 4],
  ['<=', 4],
  ['>', 4],
  ['>=', 4],
  ['+', 5],
  ['-', 5],
  ['*', 6],
  ['/', 6],
  ['%', 6],
])
const functions = new Map<string, [number, number]>([
  ['len', [1, 1]],
  ['trim', [1, 1]],
  ['round', [1, 2]],
  ['min', [1, 16]],
  ['max', [1, 16]],
])
const apply = (op: string, ...args: Node[]): Node => ({ kind: 'apply', op, args })

// Only expressions in this grammar can enter the tree. There is no property
// access, assignment, ambient global scope, or user-defined function call.
export function parseExpression(source: string): Expression {
  const list = tokens(source)
  const ids = new Set<string>()
  let at = 0
  const peek = () => list[at].raw
  const accept = (raw: string) => {
    if (peek() !== raw) return false
    at++
    return true
  }
  function expect(raw: string) {
    if (!accept(raw)) throw Error('表达式缺少「' + raw + '」')
  }
  function primary(depth: number): Node {
    if (depth > 32) throw Error('表达式最多嵌套 32 层')
    const { raw, value } = list[at++]
    if (value !== undefined) return { kind: 'literal', value }
    if (raw === 'true' || raw === 'false') return { kind: 'literal', value: raw === 'true' }
    if (raw === '(') {
      const result = read(depth + 1)
      expect(')')
      return result
    }
    if (raw === '!' || raw === '+' || raw === '-') return apply('u' + raw, primary(depth + 1))
    if (!validIdentifier(raw)) throw Error(raw ? '无效的标识符或运算符「' + raw + '」' : '表达式不完整')
    if (!accept('(')) {
      ids.add(raw)
      return { kind: 'name', id: raw }
    }
    const bounds = functions.get(raw)
    if (!bounds) throw Error('不支持函数「' + raw + '」')
    const args: Node[] = []
    if (!accept(')')) {
      do {
        args.push(read(depth + 1))
      } while (accept(','))
      expect(')')
    }
    if (args.length < bounds[0] || args.length > bounds[1]) throw Error(raw + ' 的参数数量不正确')
    return apply(raw, ...args)
  }
  function read(depth: number, min = 0): Node {
    let left = primary(depth)
    while (true) {
      const op = peek()
      const rank = precedence.get(op)
      if (!rank || rank < min) break
      at++
      left = apply(op, left, read(depth, rank + 1))
    }
    if (min === 0 && accept('?')) {
      const yes = read(depth + 1)
      expect(':')
      return apply('?:', left, yes, read(depth + 1))
    }
    return left
  }
  const root = read(0)
  if (peek()) throw Error('表达式多出「' + peek() + '」')
  return { root, ids: [...ids] }
}

// A bounded syntax cache avoids re-parsing on each keystroke. It contains no
// input values or request results, and type checks use the current bindings.
const cache = new Map<string, Expression>()
function compiled(source: string) {
  let expression = cache.get(source)
  if (!expression) {
    expression = parseExpression(source)
    if (cache.size >= 512) cache.delete(cache.keys().next().value!)
    cache.set(source, expression)
  }
  return expression
}
export const references = (source: string) => [...compiled(source).ids]
function lookup(values: Values, id: string) {
  const value = values.get(id)
  if (value === undefined) throw Error('找不到变量或状态机「' + id + '」')
  return bounded(value)
}
function infer(node: Node, values: Values): Kind {
  if (node.kind === 'literal') return typeof node.value as Kind
  if (node.kind === 'name') return typeof lookup(values, node.id) as Kind
  const { op, args } = node
  const kinds = args.map((a) => infer(a, values))
  const [a, b, c] = kinds
  if (op === '?:') {
    if (a !== 'boolean') throw Error('三元表达式需要布尔条件')
    if (b !== c) throw Error('三元表达式两种结果的类型必须相同')
    return b
  }
  if (['==', '!=', '===', '!=='].includes(op)) {
    if (a !== b) throw Error('判断相等时两侧类型必须相同')
    return 'boolean'
  }
  if (op === '+' && kinds.includes('string')) return 'string'
  if (['&&', '||', 'u!'].includes(op)) {
    if (kinds.some((k) => k !== 'boolean')) throw Error('逻辑运算需要布尔值')
    return 'boolean'
  }
  if (op === 'len' || op === 'trim') {
    if (a !== 'string') throw Error(op + ' 需要文字')
    return op === 'trim' ? 'string' : 'number'
  }
  if (kinds.some((k) => k !== 'number')) throw Error(op + ' 需要数字')
  return ['<', '>', '<=', '>='].includes(op) ? 'boolean' : 'number'
}

export function checkExpression(source: string, values: Values): Kind {
  return infer(compiled(source).root, values)
}

function round(value: number, digits: number) {
  if (!Number.isInteger(digits) || digits < 0 || digits > 10)
    throw Error('round 的小数位数应为 0 至 10 的整数')
  // Shift the decimal point in the decimal representation before rounding.
  // Multiplying by 100 would otherwise round e.g. 1.005 down.
  const [mantissa, exp = '0'] = String(Math.abs(value)).split('e')
  const shifted = Number(mantissa + 'e' + (Number(exp) + digits))
  if (shifted > Number.MAX_SAFE_INTEGER) return value
  return Math.sign(value) * Number(Math.round(shifted) + 'e-' + digits)
}

function run(node: Node, values: Values): Scalar {
  if (node.kind === 'literal') return node.value
  if (node.kind === 'name') return lookup(values, node.id)
  const { op, args } = node
  const left = run(args[0], values)
  if (op === '?:') return run(args[left ? 1 : 2], values)
  if (op === '&&') return left && run(args[1], values)
  if (op === '||') return left || run(args[1], values)
  const right = args[1] && run(args[1], values)
  // infer() has checked all operands, including non-executed branches.
  const a = left as number,
    b = right as number
  switch (op) {
    case 'u!':
      return !left
    case 'u+':
      return a
    case 'u-':
      return -a
    case 'len':
      return [...(left as string)].length
    case 'trim':
      return (left as string).trim()
    case 'round':
      return round(a, b ?? 0)
    case 'min':
    case 'max': {
      const rest = args.slice(2).map((arg) => run(arg, values) as number)
      return Math[op](a, b ?? a, ...rest)
    }
    case '==':
    case '===':
      return left === right
    case '!=':
    case '!==':
      return left !== right
    case '<':
      return a < b
    case '>':
      return a > b
    case '<=':
      return a <= b
    case '>=':
      return a >= b
    case '+':
      return bounded(
        typeof left === 'string' || typeof right === 'string' ? String(left) + String(right) : a + b,
      )
    case '-':
      return bounded(a - b)
    case '*':
      return bounded(a * b)
    case '/':
    case '%':
      if (!b) throw Error('除数不能为零')
      return bounded(op === '/' ? a / b : a % b)
    default:
      throw Error('不支持的运算')
  }
}

export function evaluate(source: string, values: Values, declarations: Values = values): Scalar {
  const { root } = compiled(source)
  // A partially typed number still has a declared type. Short-circuited
  // branches may reference it but the evaluated branch must have a value.
  infer(root, declarations)
  return run(root, values)
}
