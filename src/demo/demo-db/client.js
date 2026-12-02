/**
 * Drop-in replacement for the supabase-js client, backed by local demo data.
 *
 * The app imports `supabase` from a single module; swapping that module for
 * this client is the only change needed to run the whole UI without a
 * backend, which keeps the demo honest: it exercises the real screens,
 * hooks and business logic.
 */

import { DemoStore, uuid } from './store.js'
import { QueryBuilder, normalizeError } from './query.js'

const SESSION_KEY_SUFFIX = ':session'

function makeSession(user) {
  const now = Math.floor(Date.now() / 1000)
  return {
    access_token: `demo.${btoa(user.id)}.${now}`,
    refresh_token: `demo-refresh-${user.id}`,
    token_type: 'bearer',
    expires_in: 60 * 60 * 24,
    expires_at: now + 60 * 60 * 24,
    user: publicUser(user),
  }
}

function publicUser(user) {
  // Never hand the demo password back to the UI.
  const { password: _password, ...rest } = user
  return {
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'email' },
    user_metadata: {},
    created_at: new Date().toISOString(),
    ...rest,
  }
}

function authError(message, status = 400) {
  return { name: 'AuthApiError', message, status }
}

function placeholderFile(name = 'archivo') {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="100%" height="100%" fill="#f1f5f9"/><text x="50%" y="50%" font-family="sans-serif" font-size="20" fill="#64748b" text-anchor="middle">${name} (demo)</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function createDemoClient(config = {}) {
  const store = new DemoStore(config)
  const rpcHandlers = config.rpc || {}
  const functionHandlers = config.functions || {}
  const storage = typeof window !== 'undefined' ? safeLocal() : null
  const sessionKey = `${config.storageKey || 'demo'}${SESSION_KEY_SUFFIX}`
  const authListeners = new Set()
  const files = new Map() // `${bucket}/${path}` -> object URL

  let session = readSession()

  function safeLocal() {
    try { return window.localStorage } catch { return null }
  }

  function readSession() {
    try {
      const raw = storage?.getItem(sessionKey)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  }

  function writeSession(next) {
    session = next
    try {
      if (next) storage?.setItem(sessionKey, JSON.stringify(next))
      else storage?.removeItem(sessionKey)
    } catch { /* ignore */ }
  }

  function notify(event) {
    authListeners.forEach((cb) => {
      try { cb(event, session) } catch (e) { console.error(e) }
    })
  }

  const users = () => store.rows(config.authTable || 'auth_users')

  // --- auth ---------------------------------------------------------------

  const auth = {
    async signInWithPassword({ email, password }) {
      await store.delay()
      const user = users().find((u) => u.email?.toLowerCase() === String(email).toLowerCase())
      if (!user || user.password !== password) {
        return { data: { user: null, session: null }, error: authError('Invalid login credentials') }
      }
      writeSession(makeSession(user))
      notify('SIGNED_IN')
      return { data: { user: session.user, session }, error: null }
    },

    async signUp({ email, password, options = {} }) {
      await store.delay()
      if (users().some((u) => u.email?.toLowerCase() === email.toLowerCase())) {
        return { data: { user: null, session: null }, error: authError('User already registered', 422) }
      }
      const [user] = store.insertRows(config.authTable || 'auth_users', {
        id: uuid(),
        email,
        password,
        user_metadata: options.data || {},
      })
      // In the real app signUp is used by admins to create accounts, so the
      // current session is kept intact on purpose.
      return { data: { user: publicUser(user), session: null }, error: null }
    },

    async signOut() {
      writeSession(null)
      notify('SIGNED_OUT')
      return { error: null }
    },

    async getSession() {
      return { data: { session }, error: null }
    },

    async getUser() {
      return { data: { user: session?.user ?? null }, error: null }
    },

    async setSession({ access_token } = {}) {
      // Tokens issued by this client look like demo.<base64 user id>.<ts>
      try {
        const userId = atob(String(access_token).split('.')[1])
        const user = users().find((u) => u.id === userId)
        if (!user) throw new Error('invalid')
        writeSession(makeSession(user))
        notify('TOKEN_REFRESHED')
        return { data: { session, user: session.user }, error: null }
      } catch {
        return { data: { session: null, user: null }, error: authError('Invalid session', 401) }
      }
    },

    async refreshSession() {
      return { data: { session, user: session?.user ?? null }, error: null }
    },

    async updateUser(attrs) {
      if (!session) return { data: { user: null }, error: authError('Not authenticated', 401) }
      const user = users().find((u) => u.id === session.user.id)
      if (user) {
        if (attrs.password) user.password = attrs.password
        if (attrs.email) user.email = attrs.email
        if (attrs.data) user.user_metadata = { ...user.user_metadata, ...attrs.data }
        store.persist()
        writeSession(makeSession(user))
        notify('USER_UPDATED')
      }
      return { data: { user: session.user }, error: null }
    },

    async resetPasswordForEmail() {
      return { data: {}, error: null }
    },

    onAuthStateChange(callback) {
      authListeners.add(callback)
      // supabase-js fires INITIAL_SESSION right after subscribing.
      setTimeout(() => callback('INITIAL_SESSION', session), 0)
      return { data: { subscription: { unsubscribe: () => authListeners.delete(callback) } } }
    },

    admin: {
      async createUser({ email, password, user_metadata }) {
        const [user] = store.insertRows(config.authTable || 'auth_users', {
          id: uuid(), email, password, user_metadata: user_metadata || {},
        })
        return { data: { user: publicUser(user) }, error: null }
      },
      async deleteUser(id) {
        store.deleteRows(config.authTable || 'auth_users', users().filter((u) => u.id === id))
        return { data: {}, error: null }
      },
      async updateUserById(id, attrs) {
        const user = users().find((u) => u.id === id)
        if (user) Object.assign(user, attrs)
        store.persist()
        return { data: { user: user ? publicUser(user) : null }, error: null }
      },
    },
  }

  // --- storage --------------------------------------------------------------

  const storageApi = {
    from(bucket) {
      const key = (path) => `${bucket}/${path}`
      return {
        async upload(path, file) {
          await store.delay()
          try {
            files.set(key(path), URL.createObjectURL(file))
          } catch {
            files.set(key(path), placeholderFile(path.split('/').pop()))
          }
          return { data: { path, fullPath: key(path) }, error: null }
        },
        async update(path, file) {
          return this.upload(path, file)
        },
        getPublicUrl(path) {
          if (!path) return { data: { publicUrl: '' } }
          if (/^(https?:|data:|blob:)/.test(path)) return { data: { publicUrl: path } }
          return { data: { publicUrl: files.get(key(path)) || config.fileUrl?.(bucket, path) || placeholderFile(path.split('/').pop()) } }
        },
        async createSignedUrl(path) {
          return { data: { signedUrl: this.getPublicUrl(path).data.publicUrl }, error: null }
        },
        async createSignedUrls(paths) {
          return { data: paths.map((p) => ({ path: p, signedUrl: this.getPublicUrl(p).data.publicUrl })), error: null }
        },
        async download(path) {
          try {
            const res = await fetch(this.getPublicUrl(path).data.publicUrl)
            return { data: await res.blob(), error: null }
          } catch (e) {
            return { data: null, error: normalizeError(e) }
          }
        },
        async remove(paths) {
          paths.forEach((p) => files.delete(key(p)))
          return { data: paths.map((name) => ({ name })), error: null }
        },
        async list(prefix = '') {
          const names = [...files.keys()]
            .filter((k) => k.startsWith(key(prefix)))
            .map((k) => ({ name: k.slice(key(prefix).length).replace(/^\//, '') }))
          return { data: names, error: null }
        },
      }
    },
  }

  // --- realtime ---------------------------------------------------------------

  const channels = new Set()

  function channel(name) {
    const handlers = []
    let unsubscribe = null
    const ch = {
      name,
      on(type, filter, callback) {
        if (type === 'postgres_changes') handlers.push({ filter, callback })
        return ch
      },
      subscribe(statusCallback) {
        unsubscribe = store.subscribe(({ eventType, table, row }) => {
          handlers.forEach(({ filter, callback }) => {
            if (filter.table && filter.table !== table) return
            if (filter.event && filter.event !== '*' && filter.event !== eventType) return
            if (filter.filter) {
              const [col, op, val] = filter.filter.split(/[=.]/)
              if (op === 'eq' && String(row[col]) !== String(val)) return
            }
            const payload = { eventType, table, schema: 'public', new: eventType === 'DELETE' ? {} : { ...row }, old: eventType === 'DELETE' ? { ...row } : {} }
            setTimeout(() => callback(payload), 0)
          })
        })
        setTimeout(() => statusCallback?.('SUBSCRIBED'), 0)
        channels.add(ch)
        return ch
      },
      unsubscribe() {
        unsubscribe?.()
        channels.delete(ch)
        return Promise.resolve('ok')
      },
      send() { return Promise.resolve('ok') },
    }
    return ch
  }

  // --- rpc / functions ---------------------------------------------------------

  function rpc(name, args = {}) {
    const handler = rpcHandlers[name]
    let rows
    let error = null
    try {
      if (!handler) throw new Error(`Función RPC "${name}" no disponible en la demo`)
      rows = handler(args, store, { session })
    } catch (e) {
      error = normalizeError(e)
    }
    const builder = new QueryBuilder(store, `rpc:${name}`, { source: Array.isArray(rows) ? rows : [] })
    // Scalars / objects come back as-is, arrays still accept .eq(), .order()...
    if (!Array.isArray(rows) || error) {
      builder.then = (resolve, reject) =>
        store.delay().then(() => (error ? { data: null, error } : { data: rows ?? null, error: null })).then(resolve, reject)
    }
    return builder
  }

  const functions = {
    async invoke(name, { body } = {}) {
      await store.delay()
      const handler = functionHandlers[name]
      if (!handler) return { data: null, error: { message: `Función "${name}" no disponible en la demo` } }
      try {
        return { data: await handler(body, store, { session, auth }), error: null }
      } catch (e) {
        return { data: null, error: normalizeError(e) }
      }
    },
  }

  return {
    isDemo: true,
    store,
    from: (table) => new QueryBuilder(store, table),
    schema: () => ({ from: (table) => new QueryBuilder(store, table) }),
    rpc,
    auth,
    storage: storageApi,
    functions,
    channel,
    removeChannel: (ch) => ch?.unsubscribe?.(),
    removeAllChannels: () => Promise.all([...channels].map((c) => c.unsubscribe())),
    getChannels: () => [...channels],
    resetDemo() {
      store.reset()
      writeSession(null)
      notify('SIGNED_OUT')
    },
  }
}
