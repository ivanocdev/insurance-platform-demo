/**
 * Resolves embedded resources ("clientes(nombre)") between demo tables.
 *
 * Real Postgres knows the foreign keys; here we infer them from naming
 * conventions used across the schema (cliente_id, id_cliente, ...) and allow
 * explicit overrides in the seed config for the ambiguous cases.
 */

/** Spanish/English-friendly singular form: polizas -> poliza, roles -> rol. */
export function singular(name) {
  if (/(?<=[rlnd])es$/.test(name)) return name.slice(0, -2)
  if (name.endsWith('s')) return name.slice(0, -1)
  return name
}

function fkCandidates(table) {
  const s = singular(table)
  // Compound names singularize their first word: polizas_amparo -> poliza_amparo
  const [head, ...rest] = table.split('_')
  const compound = rest.length ? [singular(head), ...rest].join('_') : s
  return [...new Set([`${compound}_id`, `${s}_id`, `id_${s}`, `${table}_id`, `id_${table}`])]
}

function sampleRow(db, table) {
  return db.rows(table)[0] || {}
}

function hasColumn(db, table, column) {
  if (db.schema?.[table]?.includes(column)) return true
  return db.rows(table).some((r) => column in r)
}

function findTableForColumn(db, column) {
  const base = column.replace(/^id_/, '').replace(/_id$/, '')
  const candidates = [base, `${base}s`, `${base}es`]
  return candidates.find((t) => db.hasTable(t)) ?? null
}

/**
 * Turns a constraint name like "polizas_creado_por_fkey" into the column it
 * covers ("creado_por") by peeling table-name prefixes.
 */
function columnFromConstraint(db, hint, parentTable, target) {
  const body = hint.replace(/_fkey$/, '')
  const tokens = body.split('_')
  for (let i = 1; i < tokens.length; i++) {
    const column = tokens.slice(i).join('_')
    if (hasColumn(db, parentTable, column)) return { column, side: 'parent' }
    if (hasColumn(db, target, column)) return { column, side: 'target' }
  }
  return null
}

function manyToOne(db, target, row, column, references) {
  const value = row[column]
  if (value === null || value === undefined) return { target, related: null, many: false }
  const pk = references || db.primaryKey(target)
  return {
    target,
    related: db.rows(target).find((t) => String(t[pk]) === String(value)) ?? null,
    many: false,
  }
}

function oneToMany(db, target, row, column, parentTable, references) {
  const pk = references || db.primaryKey(parentTable)
  return {
    target,
    related: db.rows(target).filter((t) => String(t[column]) === String(row[pk])),
    many: true,
  }
}

export function resolveEmbed(db, parentTable, row, node) {
  let { target, hint } = node

  // Explicit override: relations: { "ventas.usuarios": { table, column, type, references } }
  const override = db.relations?.[`${parentTable}.${node.alias}`] || db.relations?.[`${parentTable}.${target}`]
  if (override) {
    const table = override.table || target
    return override.type === 'many'
      ? oneToMany(db, table, row, override.column, parentTable, override.references)
      : manyToOne(db, table, row, override.column, override.references)
  }

  // "roles:id_rol(...)" -> target is actually the FK column on the parent.
  if (!db.hasTable(target) && target in row) {
    const table = findTableForColumn(db, target) || node.alias
    return manyToOne(db, table, row, target)
  }

  if (hint) {
    if (hint.endsWith('_fkey')) {
      const found = columnFromConstraint(db, hint, parentTable, target)
      if (found?.side === 'parent') return manyToOne(db, target, row, found.column)
      if (found?.side === 'target') return oneToMany(db, target, row, found.column, parentTable)
    } else if (hint in row) {
      return manyToOne(db, target, row, hint)
    } else if (hasColumn(db, target, hint)) {
      return oneToMany(db, target, row, hint, parentTable)
    }
  }

  // Many-to-one: the parent row holds the key (poliza.cliente_id -> clientes)
  const local = fkCandidates(target).find((c) => c in row || hasColumn(db, parentTable, c))
  if (local) return manyToOne(db, target, row, local)

  // One-to-many: the target rows point back (pagos.poliza_id -> polizas)
  const remote = fkCandidates(parentTable).find((c) => hasColumn(db, target, c))
  if (remote) return oneToMany(db, target, row, remote, parentTable)

  if (Object.keys(sampleRow(db, target)).length) {
    console.warn(`[demo-db] No se pudo resolver la relación ${parentTable} -> ${target}`)
  }
  return { target, related: null, many: false }
}
