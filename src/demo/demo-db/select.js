/**
 * Parser for PostgREST select strings.
 *
 *   "id, nombre, cliente:clientes!inner(nombre, apellido), pagos(*)"
 *
 * becomes a small tree the query engine walks to project each row.
 */

const cache = new Map()

function splitTopLevel(input) {
  const parts = []
  let depth = 0
  let current = ''
  for (const ch of input) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) parts.push(current)
  return parts.map((p) => p.trim()).filter(Boolean)
}

function parseNode(raw) {
  if (raw === '*') return { type: 'star' }

  const open = raw.indexOf('(')
  if (open !== -1 && raw.endsWith(')')) {
    // Embedded resource: [alias:]target[!hint][!inner](children)
    let head = raw.slice(0, open).trim()
    const children = parse(raw.slice(open + 1, -1))
    let alias = null
    if (head.includes(':')) {
      ;[alias, head] = head.split(':').map((s) => s.trim())
    }
    const [target, ...modifiers] = head.split('!').map((s) => s.trim())
    const inner = modifiers.includes('inner')
    const hint = modifiers.find((m) => m !== 'inner' && m !== 'left') ?? null
    return { type: 'embed', alias: alias || target, target, hint, inner, children }
  }

  // Plain column, optionally renamed and/or cast: "alias:col::text"
  let name = raw.replace(/::\w+$/, '')
  let alias = null
  if (name.includes(':')) {
    ;[alias, name] = name.split(':').map((s) => s.trim())
  }
  const jsonKey = name.split(/->>?/).pop()
  return { type: 'column', name, alias: alias || jsonKey }
}

export function parse(select) {
  const normalized = (select || '*').replace(/\s+/g, ' ').trim()
  if (cache.has(normalized)) return cache.get(normalized)
  const tree = splitTopLevel(normalized).map(parseNode)
  cache.set(normalized, tree)
  return tree
}

export { parse as parseSelect }
