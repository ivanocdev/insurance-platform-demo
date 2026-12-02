import { describe, it, expect, beforeEach } from 'vitest'
import { createDemoClient } from '../index.js'
import { parseSelect } from '../select.js'
import { parseLogicTree } from '../query.js'

const seed = () => ({
  auth_users: [{ id: 'u-1', email: 'admin@demo.com', password: 'demo1234' }],
  roles: [{ id: 1, nombre: 'admin' }, { id: 2, nombre: 'ventas' }],
  usuarios: [
    { id: 1, nombre: 'Ana', id_rol: 1, oficina_id: 1 },
    { id: 2, nombre: 'Luis', id_rol: 2, oficina_id: 2 },
  ],
  oficinas: [{ id: 1, nombre: 'Centro' }, { id: 2, nombre: 'Norte' }],
  clientes: [{ id: 10, nombre: 'María', apellido: 'López' }],
  polizas: [
    { id: 100, cliente_id: 10, oficina_id: 1, creado_por: 1, estatus: 'activa', prima: 1200, tags: ['auto'] },
    { id: 101, cliente_id: 10, oficina_id: 2, creado_por: 2, estatus: 'cancelada', prima: 800, tags: [] },
    { id: 102, cliente_id: null, oficina_id: 2, creado_por: 2, estatus: 'activa', prima: null, tags: ['moto'] },
  ],
  pagos: [
    { id: 1, poliza_id: 100, monto: 600 },
    { id: 2, poliza_id: 100, monto: 600 },
    { id: 3, poliza_id: 101, monto: 800 },
  ],
})

let db
beforeEach(() => {
  db = createDemoClient({ seed: seed(), latency: [0, 0] })
})

describe('select parser', () => {
  it('handles aliases, hints and inner joins', () => {
    const [star, embed] = parseSelect('*, creador:usuarios!polizas_creado_por_fkey!inner(nombre)')
    expect(star.type).toBe('star')
    expect(embed).toMatchObject({ alias: 'creador', target: 'usuarios', hint: 'polizas_creado_por_fkey', inner: true })
  })

  it('parses nested logic trees', () => {
    const tree = parseLogicTree('estatus.eq.activa,and(prima.gt.100,prima.lt.900)')
    expect(tree).toHaveLength(2)
    expect(tree[1].type).toBe('and')
  })
})

describe('filters', () => {
  it('supports eq, gt, in, is and not', async () => {
    expect((await db.from('polizas').select('id').eq('estatus', 'activa')).data).toHaveLength(2)
    expect((await db.from('polizas').select('id').gt('prima', 900)).data.map((r) => r.id)).toEqual([100])
    expect((await db.from('polizas').select('id').in('id', [100, 102])).data).toHaveLength(2)
    expect((await db.from('polizas').select('id').is('cliente_id', null)).data).toEqual([{ id: 102 }])
    expect((await db.from('polizas').select('id').not('cliente_id', 'is', null)).data).toHaveLength(2)
  })

  it('supports or() strings and ilike wildcards', async () => {
    const { data } = await db.from('polizas').select('id').or('estatus.eq.cancelada,prima.is.null')
    expect(data.map((r) => r.id).sort()).toEqual([101, 102])
    const { data: c } = await db.from('clientes').select('nombre').ilike('apellido', '%LÓP%')
    expect(c).toHaveLength(1)
  })

  it('supports filter() with the generic operator syntax', async () => {
    const { data } = await db.from('polizas').select('id').filter('id', 'in', '(100,101)')
    expect(data).toHaveLength(2)
  })

  it('checks array containment', async () => {
    const { data } = await db.from('polizas').select('id').contains('tags', ['auto'])
    expect(data).toEqual([{ id: 100 }])
  })
})

describe('embeds', () => {
  it('resolves many-to-one by convention', async () => {
    const { data } = await db.from('polizas').select('id, clientes(nombre)').eq('id', 100).single()
    expect(data.clientes).toEqual({ nombre: 'María' })
  })

  it('resolves one-to-many by convention', async () => {
    const { data } = await db.from('polizas').select('id, pagos(monto)').eq('id', 100).single()
    expect(data.pagos).toHaveLength(2)
  })

  it('resolves constraint-name hints', async () => {
    const { data } = await db.from('polizas').select('id, creador:usuarios!polizas_creado_por_fkey(nombre)').eq('id', 101).single()
    expect(data.creador.nombre).toBe('Luis')
  })

  it('resolves column-name embeds like roles:id_rol(...)', async () => {
    const { data } = await db.from('usuarios').select('nombre, roles:id_rol(nombre)').eq('id', 1).single()
    expect(data.roles.nombre).toBe('admin')
  })

  it('filters parents through !inner embeds', async () => {
    const { data } = await db
      .from('pagos')
      .select('id, polizas!inner(oficina_id)')
      .eq('polizas.oficina_id', 1)
    expect(data.map((p) => p.id)).toEqual([1, 2])
  })
})

describe('filters on embeds', () => {
  it('treats an embed without rows as null', async () => {
    const { data } = await db.from('polizas').select('id, pagos(id)').not('pagos', 'is', null)
    expect(data.map((p) => p.id)).toEqual([100, 101])
  })
})

describe('compound table names', () => {
  it('links polizas_amparo <-> pagos_amparo through poliza_amparo_id', async () => {
    const client = createDemoClient({
      latency: [0, 0],
      seed: {
        polizas_amparo: [{ id: 1, numero: 'A1' }],
        pagos_amparo: [{ id: 9, poliza_amparo_id: 1 }],
      },
    })
    const { data } = await client.from('polizas_amparo').select('id, pagos_amparo(id)').single()
    expect(data.pagos_amparo).toEqual([{ id: 9 }])
    const { data: pago } = await client.from('pagos_amparo').select('id, polizas_amparo(numero)').single()
    expect(pago.polizas_amparo.numero).toBe('A1')
  })
})

describe('modifiers', () => {
  it('orders with nulls last on ascending', async () => {
    const { data } = await db.from('polizas').select('id, prima').order('prima', { ascending: true })
    expect(data.map((r) => r.id)).toEqual([101, 100, 102])
  })

  it('returns counts and ranges', async () => {
    const { data, count } = await db.from('polizas').select('*', { count: 'exact' }).range(0, 1)
    expect(data).toHaveLength(2)
    expect(count).toBe(3)
  })

  it('errors on single() with multiple rows like PostgREST', async () => {
    const { error } = await db.from('polizas').select('*').single()
    expect(error.code).toBe('PGRST116')
  })
})

describe('mutations', () => {
  it('inserts with generated ids and returns rows when selected', async () => {
    const { data } = await db.from('clientes').insert({ nombre: 'Pedro' }).select().single()
    expect(data.id).toBe(11)
    expect(data.created_at).toBeTruthy()
  })

  it('updates and deletes only matching rows', async () => {
    await db.from('polizas').update({ estatus: 'vencida' }).eq('oficina_id', 2)
    const { data } = await db.from('polizas').select('estatus').eq('oficina_id', 2)
    expect(data.every((r) => r.estatus === 'vencida')).toBe(true)

    await db.from('pagos').delete().eq('poliza_id', 100)
    expect((await db.from('pagos').select('*')).data).toHaveLength(1)
  })

  it('upserts on a conflict column', async () => {
    await db.from('oficinas').upsert({ id: 1, nombre: 'Centro Histórico' })
    await db.from('oficinas').upsert({ id: 3, nombre: 'Sur' })
    const { data } = await db.from('oficinas').select('nombre').order('id')
    expect(data.map((o) => o.nombre)).toEqual(['Centro Histórico', 'Norte', 'Sur'])
  })
})

describe('auth', () => {
  it('signs in with the demo credentials and rejects wrong passwords', async () => {
    const bad = await db.auth.signInWithPassword({ email: 'admin@demo.com', password: 'x' })
    expect(bad.error).toBeTruthy()
    const ok = await db.auth.signInWithPassword({ email: 'admin@demo.com', password: 'demo1234' })
    expect(ok.data.user.email).toBe('admin@demo.com')
    expect(ok.data.user.password).toBeUndefined()
    expect((await db.auth.getSession()).data.session).toBeTruthy()
  })
})

describe('session restore', () => {
  it('restores a session from its access token', async () => {
    const { data } = await db.auth.signInWithPassword({ email: 'admin@demo.com', password: 'demo1234' })
    await db.auth.signOut()
    const restored = await db.auth.setSession({ access_token: data.session.access_token })
    expect(restored.data.user.id).toBe('u-1')
    expect((await db.auth.setSession({ access_token: 'nope' })).error).toBeTruthy()
  })
})

describe('realtime', () => {
  it('pushes inserts to subscribed channels', async () => {
    const events = []
    db.channel('pagos').on('postgres_changes', { event: 'INSERT', table: 'pagos' }, (p) => events.push(p)).subscribe()
    await db.from('pagos').insert({ poliza_id: 102, monto: 50 })
    await new Promise((r) => setTimeout(r, 5))
    expect(events).toHaveLength(1)
    expect(events[0].new.monto).toBe(50)
  })
})

describe('rpc', () => {
  it('runs registered handlers and reports unknown functions', async () => {
    const client = createDemoClient({
      seed: seed(),
      latency: [0, 0],
      rpc: { total_pagos: ({ poliza }, store) => store.rows('pagos').filter((p) => p.poliza_id === poliza).reduce((s, p) => s + p.monto, 0) },
    })
    expect((await client.rpc('total_pagos', { poliza: 100 })).data).toBe(1200)
    expect((await client.rpc('nope')).error).toBeTruthy()
  })
})
