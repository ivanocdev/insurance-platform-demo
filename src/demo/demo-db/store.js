/**
 * In-memory table store with optional localStorage persistence.
 *
 * Every visitor gets their own copy of the seed data, so they can create,
 * edit and delete records freely without affecting anyone else.
 */

const isNil = (v) => v === null || v === undefined

// structuredClone isn't available in every JS runtime (e.g. Hermes on React Native).
export const clone = (value) =>
  globalThis.structuredClone
    ? globalThis.structuredClone(value)
    : value === undefined
      ? value
      : JSON.parse(JSON.stringify(value))

function safeStorage() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const key = '__demo_probe__'
    window.localStorage.setItem(key, '1')
    window.localStorage.removeItem(key)
    return window.localStorage
  } catch {
    return null
  }
}

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

export class DemoStore {
  constructor({ seed = {}, storageKey = null, relations = {}, schema = {}, primaryKeys = {}, defaults = {}, latency = [40, 160] } = {}) {
    this.seed = seed
    this.storageKey = storageKey
    this.relations = relations
    this.schema = schema
    this.primaryKeys = primaryKeys
    this.defaults = defaults
    this.latency = latency
    this.storage = storageKey ? safeStorage() : null
    this.listeners = new Set()
    this.tables = this._load()
  }

  _load() {
    if (this.storage) {
      try {
        const raw = this.storage.getItem(this.storageKey)
        if (raw) return JSON.parse(raw)
      } catch {
        // Corrupted snapshot: fall back to the seed.
      }
    }
    return clone(this.seed)
  }

  persist() {
    if (!this.storage) return
    clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => {
      try {
        this.storage.setItem(this.storageKey, JSON.stringify(this.tables))
      } catch {
        // Quota exceeded or private mode: the demo keeps working in memory.
      }
    }, 150)
  }

  reset() {
    this.tables = clone(this.seed)
    if (this.storage) {
      try { this.storage.removeItem(this.storageKey) } catch { /* ignore */ }
    }
  }

  delay() {
    const [min, max] = this.latency
    const ms = min + Math.random() * (max - min)
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  hasTable(name) {
    return Object.prototype.hasOwnProperty.call(this.tables, name)
  }

  rows(name) {
    if (!this.hasTable(name)) this.tables[name] = []
    return this.tables[name]
  }

  primaryKey(table) {
    return this.primaryKeys[table] || 'id'
  }

  _nextId(table) {
    const pk = this.primaryKey(table)
    const rows = this.rows(table)
    const sample = rows.find((r) => !isNil(r[pk]))
    if (sample && typeof sample[pk] === 'string') return uuid()
    const max = rows.reduce((m, r) => Math.max(m, Number(r[pk]) || 0), 0)
    return max + 1
  }

  _withDefaults(table, row) {
    const pk = this.primaryKey(table)
    const now = new Date().toISOString()
    const tableDefaults = typeof this.defaults[table] === 'function' ? this.defaults[table](row, this) : this.defaults[table] || {}
    return {
      ...tableDefaults,
      ...row,
      [pk]: isNil(row[pk]) ? this._nextId(table) : row[pk],
      created_at: row.created_at ?? now,
    }
  }

  insertRows(table, values) {
    const list = Array.isArray(values) ? values : [values]
    const inserted = list.map((v) => {
      const row = this._withDefaults(table, clone(v))
      this.rows(table).push(row)
      return row
    })
    this._emit('INSERT', table, inserted)
    this.persist()
    return inserted
  }

  upsertRows(table, values, { onConflict } = {}) {
    const list = Array.isArray(values) ? values : [values]
    const keys = (onConflict || this.primaryKey(table)).split(',').map((k) => k.trim())
    const result = []
    for (const v of list) {
      const existing = this.rows(table).find((r) => keys.every((k) => !isNil(v[k]) && String(r[k]) === String(v[k])))
      if (existing) {
        Object.assign(existing, clone(v), { updated_at: new Date().toISOString() })
        this._emit('UPDATE', table, [existing])
        result.push(existing)
      } else {
        result.push(...this.insertRows(table, v))
      }
    }
    this.persist()
    return result
  }

  updateRows(table, matches, values) {
    const changes = clone(values)
    matches.forEach((row) => Object.assign(row, changes))
    if (matches.length) this._emit('UPDATE', table, matches)
    this.persist()
    return matches
  }

  deleteRows(table, matches) {
    const doomed = new Set(matches)
    this.tables[table] = this.rows(table).filter((r) => !doomed.has(r))
    if (matches.length) this._emit('DELETE', table, matches)
    this.persist()
    return matches
  }

  // --- change feed (used to fake realtime channels) ---------------------------

  subscribe(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  _emit(eventType, table, rows) {
    for (const listener of this.listeners) {
      rows.forEach((row) => listener({ eventType, table, row }))
    }
  }
}
