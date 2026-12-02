/**
 * Query engine for the demo database.
 *
 * Implements the subset of the PostgREST / supabase-js query builder that the
 * app actually uses, so the UI code can stay exactly the same whether it talks
 * to a real backend or to the in-memory demo data.
 */

import { parseSelect } from './select.js'
import { resolveEmbed } from './relations.js'
import { clone } from './store.js'

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

const isNil = (v) => v === null || v === undefined

/** Postgres-like loose equality: '5' == 5, 'true' == true. */
function looseEq(a, b) {
  if (isNil(a) || isNil(b)) return isNil(a) && isNil(b)
  if (typeof a === 'boolean' || typeof b === 'boolean') return String(a) === String(b)
  if (typeof a === 'number' || typeof b === 'number') {
    const na = Number(a)
    const nb = Number(b)
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na === nb
  }
  return String(a) === String(b)
}

function compare(a, b) {
  if (isNil(a) && isNil(b)) return 0
  if (isNil(a)) return 1
  if (isNil(b)) return -1
  const na = Number(a)
  const nb = Number(b)
  if (typeof a !== 'boolean' && !Number.isNaN(na) && !Number.isNaN(nb) && a !== '' && b !== '') {
    return na - nb
  }
  return String(a).localeCompare(String(b))
}

function likeToRegex(pattern, flags) {
  const escaped = String(pattern)
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[%*]/g, '.*')
    .replace(/_/g, '.')
  return new RegExp(`^${escaped}$`, flags)
}

/** Reads `a.b.c` paths and `col->key` / `col->>key` JSON accessors. */
export function readPath(row, path) {
  if (!row) return undefined
  const jsonParts = path.split(/->>?/)
  // Dotted paths walk into embedded resources: "oficinas.nombre"
  let value = jsonParts[0].split('.').reduce((acc, key) => (isNil(acc) ? undefined : acc[key]), row)
  for (let i = 1; i < jsonParts.length; i++) {
    if (isNil(value)) return undefined
    if (typeof value === 'string') {
      try { value = JSON.parse(value) } catch { return undefined }
    }
    value = value[jsonParts[i].replace(/'/g, '')]
  }
  return value
}

function parseListLiteral(value) {
  if (Array.isArray(value)) return value
  return String(value)
    .replace(/^\(|\)$/g, '')
    .split(',')
    .map((v) => v.trim().replace(/^"|"$/g, ''))
}

function coerceLiteral(value) {
  if (value === 'null') return null
  if (value === 'true') return true
  if (value === 'false') return false
  return value
}

/** Evaluates a single PostgREST operator against a value. */
export function applyOperator(cell, op, value) {
  switch (op) {
    case 'eq': return looseEq(cell, value)
    case 'neq': return !looseEq(cell, value)
    case 'gt': return !isNil(cell) && compare(cell, value) > 0
    case 'gte': return !isNil(cell) && compare(cell, value) >= 0
    case 'lt': return !isNil(cell) && compare(cell, value) < 0
    case 'lte': return !isNil(cell) && compare(cell, value) <= 0
    case 'like': return !isNil(cell) && likeToRegex(value).test(String(cell))
    case 'ilike': return !isNil(cell) && likeToRegex(value, 'i').test(String(cell))
    case 'is':
      if (value === null || value === 'null') return isNil(cell)
      return looseEq(cell, value)
    case 'in': return parseListLiteral(value).some((v) => looseEq(cell, v))
    case 'cs':
    case 'contains': {
      if (Array.isArray(cell)) return parseListLiteral(value).every((v) => cell.some((c) => looseEq(c, v)))
      if (cell && typeof cell === 'object' && typeof value === 'object') {
        return Object.entries(value).every(([k, v]) => looseEq(cell[k], v))
      }
      return !isNil(cell) && String(cell).includes(String(value))
    }
    case 'cd':
    case 'containedBy':
      return Array.isArray(cell) && cell.every((c) => parseListLiteral(value).some((v) => looseEq(c, v)))
    case 'ov':
    case 'overlaps':
      return Array.isArray(cell) && parseListLiteral(value).some((v) => cell.some((c) => looseEq(c, v)))
    case 'fts':
    case 'plfts':
    case 'phfts':
    case 'wfts':
      return !isNil(cell) && String(cell).toLowerCase().includes(String(value).toLowerCase())
    default:
      console.warn(`[demo-db] Operador no soportado: ${op}`)
      return true
  }
}

/**
 * Parses the string syntax used by `.or()` / `.not()`:
 *   "estatus.eq.activa,and(precio.gt.10,precio.lt.50)"
 */
export function parseLogicTree(input) {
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
  if (current) parts.push(current)

  return parts.map((raw) => {
    const part = raw.trim()
    const group = part.match(/^(not\.)?(and|or)\((.*)\)$/)
    if (group) {
      return { type: group[2], negate: Boolean(group[1]), children: parseLogicTree(group[3]) }
    }
    const segments = part.split('.')
    const column = segments.shift()
    let negate = false
    if (segments[0] === 'not') {
      negate = true
      segments.shift()
    }
    const op = segments.shift()
    const value = coerceLiteral(segments.join('.'))
    return { type: 'cond', column, op, value, negate }
  })
}

function evalLogic(row, node, combinator = 'or') {
  const nodes = Array.isArray(node) ? node : [node]
  const results = nodes.map((n) => {
    let ok
    if (n.type === 'cond') ok = applyOperator(readPath(row, n.column), n.op, n.value)
    else ok = evalLogic(row, n.children, n.type)
    return n.negate ? !ok : ok
  })
  return combinator === 'and' ? results.every(Boolean) : results.some(Boolean)
}

// ---------------------------------------------------------------------------
// Query builder
// ---------------------------------------------------------------------------

/**
 * Chainable, thenable builder. Nothing runs until the builder is awaited,
 * the same as supabase-js.
 */
export class QueryBuilder {
  constructor(db, table, { source } = {}) {
    this.db = db
    this.table = table
    this.source = source // optional fixed rows (used by rpc results)
    this.action = 'select'
    this.columns = '*'
    this.filters = [] // { column, test(row) }
    this.orders = []
    this.limitCount = null
    this.rangeFrom = null
    this.rangeTo = null
    this.singleMode = null // 'single' | 'maybe'
    this.countMode = null
    this.headOnly = false
    this.payload = null
    this.options = {}
    this.returning = false
    this.throwErrors = false
  }

  // --- actions -------------------------------------------------------------

  select(columns = '*', { count, head } = {}) {
    if (this.action === 'select') {
      this.columns = columns
    } else {
      // insert(...).select() -> return the affected rows
      this.returning = true
      this.columns = columns
    }
    if (count) this.countMode = count
    if (head) this.headOnly = true
    return this
  }

  insert(values, options = {}) {
    this.action = 'insert'
    this.payload = values
    this.options = options
    return this
  }

  upsert(values, options = {}) {
    this.action = 'upsert'
    this.payload = values
    this.options = options
    return this
  }

  update(values, options = {}) {
    this.action = 'update'
    this.payload = values
    this.options = options
    return this
  }

  delete(options = {}) {
    this.action = 'delete'
    this.options = options
    return this
  }

  // --- filters ---------------------------------------------------------------

  _addFilter(column, test, meta = null) {
    this.filters.push({ column, test, meta })
    return this
  }

  _op(column, op, value, negate = false) {
    const test = (row) => {
      const ok = applyOperator(readPath(row, column), op, value)
      return negate ? !ok : ok
    }
    return this._addFilter(column, test, { op, value, negate })
  }

  eq(c, v) { return this._op(c, 'eq', v) }
  neq(c, v) { return this._op(c, 'neq', v) }
  gt(c, v) { return this._op(c, 'gt', v) }
  gte(c, v) { return this._op(c, 'gte', v) }
  lt(c, v) { return this._op(c, 'lt', v) }
  lte(c, v) { return this._op(c, 'lte', v) }
  like(c, v) { return this._op(c, 'like', v) }
  ilike(c, v) { return this._op(c, 'ilike', v) }
  is(c, v) { return this._op(c, 'is', v) }
  in(c, values) { return this._op(c, 'in', values) }
  contains(c, v) { return this._op(c, 'contains', v) }
  containedBy(c, v) { return this._op(c, 'containedBy', v) }
  overlaps(c, v) { return this._op(c, 'overlaps', v) }
  textSearch(c, v) { return this._op(c, 'fts', v) }

  match(obj) {
    Object.entries(obj || {}).forEach(([c, v]) => this.eq(c, v))
    return this
  }

  filter(column, op, value) {
    let parsedValue = value
    if (op === 'in' && typeof value === 'string') parsedValue = parseListLiteral(value)
    return this._op(column, op, coerceLiteral(parsedValue))
  }

  not(column, op, value) {
    return this._op(column, op, coerceLiteral(value), true)
  }

  or(expression, { foreignTable, referencedTable } = {}) {
    const tree = parseLogicTree(expression)
    const prefix = foreignTable || referencedTable
    if (prefix) {
      // Filters the embedded rows instead of the parent rows.
      this.filters.push({ column: `${prefix}.`, embedOr: { prefix, tree } })
      return this
    }
    return this._addFilter(null, (row) => evalLogic(row, tree, 'or'))
  }

  // --- modifiers -------------------------------------------------------------

  order(column, { ascending = true, nullsFirst, foreignTable, referencedTable } = {}) {
    this.orders.push({ column, ascending, nullsFirst, embed: foreignTable || referencedTable })
    return this
  }

  limit(count, { foreignTable, referencedTable } = {}) {
    if (foreignTable || referencedTable) return this
    this.limitCount = count
    return this
  }

  range(from, to) {
    this.rangeFrom = from
    this.rangeTo = to
    return this
  }

  single() { this.singleMode = 'single'; return this }
  maybeSingle() { this.singleMode = 'maybe'; return this }
  abortSignal() { return this }
  returns() { return this }
  csv() { return this }
  throwOnError() { this.throwErrors = true; return this }

  // --- execution -------------------------------------------------------------

  then(resolve, reject) {
    return this.db
      .delay()
      .then(() => this._execute())
      .then((result) => {
        if (this.throwErrors && result.error) throw result.error
        return result
      })
      .then(resolve, reject)
  }

  catch(reject) { return this.then(undefined, reject) }
  finally(fn) { return this.then((v) => { fn(); return v }, (e) => { fn(); throw e }) }

  _execute() {
    try {
      switch (this.action) {
        case 'insert': return this._finish(this.db.insertRows(this.table, this.payload))
        case 'upsert': return this._finish(this.db.upsertRows(this.table, this.payload, this.options))
        case 'update': return this._finish(this.db.updateRows(this.table, this._matches(), this.payload))
        case 'delete': return this._finish(this.db.deleteRows(this.table, this._matches()))
        default: return this._select()
      }
    } catch (error) {
      return { data: null, error: normalizeError(error), count: null, status: 400 }
    }
  }

  /** Rows of the base table that pass the filters on its own columns. */
  _matches() {
    const rows = this.source ?? this.db.rows(this.table)
    const own = this.filters.filter((f) => !this._isEmbedFilter(f))
    return rows.filter((row) => own.every((f) => f.test(row)))
  }

  _isEmbedFilter(filter) {
    if (filter.embedOr) return true
    if (!filter.column) return false
    const prefix = filter.column.split('.')[0]
    return this._embedAliases().has(prefix)
  }

  _embedAliases() {
    if (!this._aliases) {
      this._aliases = new Set(
        parseSelect(this.columns)
          .filter((n) => n.type === 'embed')
          .map((n) => n.alias),
      )
    }
    return this._aliases
  }

  _finish(affected) {
    if (!this.returning) {
      return { data: null, error: null, count: affected.length, status: this.action === 'insert' ? 201 : 204 }
    }
    const shaped = affected.map((row) => this._shape(this.table, row, parseSelect(this.columns)))
    return this._wrapSingle(shaped, shaped.length)
  }

  _select() {
    const tree = parseSelect(this.columns)
    let rows = this._matches().map((row) => this._shape(this.table, row, tree))

    // Embedded filters (e.g. .eq('polizas.oficina_id', 3) with polizas!inner)
    rows = this._applyEmbedFilters(rows, tree)

    for (const ord of [...this.orders].reverse()) {
      if (ord.embed) {
        rows.forEach((r) => {
          if (Array.isArray(r[ord.embed])) r[ord.embed] = sortRows(r[ord.embed], ord)
        })
      } else {
        rows = sortRows(rows, ord)
      }
    }

    const total = rows.length
    if (this.rangeFrom !== null) rows = rows.slice(this.rangeFrom, this.rangeTo + 1)
    if (this.limitCount !== null) rows = rows.slice(0, this.limitCount)

    if (this.headOnly) return { data: null, error: null, count: total, status: 200 }
    return this._wrapSingle(rows, total)
  }

  _applyEmbedFilters(rows, tree) {
    const embedFilters = this.filters.filter((f) => this._isEmbedFilter(f))
    if (!embedFilters.length) return rows
    const embeds = Object.fromEntries(tree.filter((n) => n.type === 'embed').map((n) => [n.alias, n]))

    return rows.filter((row) => {
      for (const f of embedFilters) {
        const prefix = f.embedOr ? f.embedOr.prefix : f.column.split('.')[0]
        const node = embeds[prefix]
        if (!f.embedOr && f.column === prefix) {
          // Filter on the embed itself, e.g. .not('chat_history', 'is', null):
          // an empty list counts as null, like a left join with no matches.
          const value = row[prefix]
          const cell = Array.isArray(value) ? (value.length ? value : null) : value
          const ok = applyOperator(cell, f.meta.op, f.meta.value)
          if (!(f.meta.negate ? !ok : ok)) return false
          continue
        }
        const sub = f.column.slice(prefix.length + 1)
        const test = f.embedOr
          ? (r) => evalLogic(r, f.embedOr.tree, 'or')
          : (r) => {
              const ok = applyOperator(readPath(r, sub), f.meta.op, f.meta.value)
              return f.meta.negate ? !ok : ok
            }
        const value = row[prefix]
        if (Array.isArray(value)) {
          row[prefix] = value.filter(test)
          if (node?.inner && !row[prefix].length) return false
        } else if (value) {
          if (!test(value)) {
            if (node?.inner) return false
            row[prefix] = null
          }
        } else if (node?.inner) {
          return false
        }
      }
      return true
    })
  }

  _wrapSingle(rows, total) {
    const count = this.countMode ? total : null
    if (this.singleMode === 'single') {
      if (rows.length !== 1) {
        return {
          data: null,
          count,
          status: 406,
          error: {
            code: 'PGRST116',
            message: 'JSON object requested, multiple (or no) rows returned',
            details: `The result contains ${rows.length} rows`,
          },
        }
      }
      return { data: rows[0], error: null, count, status: 200 }
    }
    if (this.singleMode === 'maybe') {
      if (rows.length > 1) {
        return {
          data: null,
          count,
          status: 406,
          error: { code: 'PGRST116', message: 'JSON object requested, multiple rows returned' },
        }
      }
      return { data: rows[0] ?? null, error: null, count, status: 200 }
    }
    return { data: rows, error: null, count, status: 200 }
  }

  /** Projects a row according to the parsed select tree, resolving embeds. */
  _shape(table, row, tree) {
    const out = {}
    for (const node of tree) {
      if (node.type === 'star') {
        Object.assign(out, clone(row))
      } else if (node.type === 'column') {
        out[node.alias] = clone(readPath(row, node.name) ?? null)
      } else if (node.type === 'embed') {
        const { target, related, many } = resolveEmbed(this.db, table, row, node)
        if (many) {
          out[node.alias] = related.map((r) => this._shape(target, r, node.children))
        } else {
          out[node.alias] = related ? this._shape(target, related, node.children) : null
        }
      }
    }
    return out
  }
}

function sortRows(rows, { column, ascending, nullsFirst }) {
  return [...rows].sort((a, b) => {
    const va = readPath(a, column)
    const vb = readPath(b, column)
    if (isNil(va) || isNil(vb)) {
      if (isNil(va) && isNil(vb)) return 0
      const nullFirst = nullsFirst ?? !ascending
      return isNil(va) === nullFirst ? -1 : 1
    }
    const c = compare(va, vb)
    return ascending ? c : -c
  })
}

export function normalizeError(error) {
  if (error && typeof error === 'object' && 'message' in error) {
    return { message: error.message, code: error.code ?? 'DEMO', details: error.details ?? null, hint: null }
  }
  return { message: String(error), code: 'DEMO', details: null, hint: null }
}
