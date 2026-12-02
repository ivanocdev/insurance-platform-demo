/**
 * Demo versions of the Postgres functions the app calls with `supabase.rpc`.
 * They read and write the same in-memory tables as the rest of the demo.
 */

const uniqueSorted = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
const norm = (v) => String(v ?? "").trim().toUpperCase();
const today = () => new Date().toISOString().slice(0, 10);

function vehicleRpcs(table) {
  return {
    marcas: (_args, db) => uniqueSorted(db.rows(table).map((v) => v.marca)).map((marca) => ({ marca })),
    tipos: ({ p_marca }, db) =>
      uniqueSorted(db.rows(table).filter((v) => norm(v.marca) === norm(p_marca)).map((v) => v.tipo)).map((tipo) => ({ tipo })),
    versiones: ({ p_marca, p_tipo }, db) =>
      uniqueSorted(
        db
          .rows(table)
          .filter((v) => norm(v.marca) === norm(p_marca) && norm(v.tipo) === norm(p_tipo))
          .map((v) => v.dc),
      ).map((dc) => ({ dc })),
  };
}

const autos = vehicleRpcs("vehiculos_amis");
const motos = vehicleRpcs("motos_amis");

/** Unpaid installments of earlier policies for the same vehicle or client. */
function adeudosPrevios({ p_num_serie, p_cliente_id, p_excluir_poliza_id }, db) {
  const polizas = db
    .rows("polizas")
    .filter(
      (p) =>
        p.id !== p_excluir_poliza_id &&
        ((p_num_serie && norm(p.num_serie) === norm(p_num_serie)) || (p_cliente_id && p.cliente_id === p_cliente_id)),
    );
  const ids = new Set(polizas.map((p) => p.id));
  return db
    .rows("pagos")
    .filter((pg) => ids.has(pg.poliza_id) && pg.estatus === "ADEUDO")
    .map((pg) => {
      const p = polizas.find((x) => x.id === pg.poliza_id);
      return { poliza_id: p.id, constancia: p.constancia, num_cuota: pg.num_cuota, monto: pg.monto, fecha_vencimiento: pg.fecha_vencimiento };
    });
}

let folios = { poliza: 900, TALLER: 100, MEDICO: 100 };

export const rpc = {
  get_todas_marcas: autos.marcas,
  get_tipos_por_marca: autos.tipos,
  get_versiones_por_marca_tipo: autos.versiones,
  get_todas_marcas_moto: motos.marcas,
  get_tipos_por_marca_moto: motos.tipos,
  get_versiones_por_marca_tipo_moto: motos.versiones,

  insertar_vehiculo_custom: ({ p_mr, p_marca, p_tipo, p_dc, p_anio }, db) => {
    const [row] = db.insertRows("vehiculos_amis", {
      cve: 0, mr: p_mr, marca: p_marca, tipo: p_tipo, dc: p_dc, dl: `${p_marca} ${p_tipo} ${p_dc}`, anio: p_anio,
    });
    return row.id;
  },

  get_estados: (_a, db) => uniqueSorted(db.rows("direcciones").map((d) => d.estado)).map((estado) => ({ estado })),
  get_municipios_por_estado: ({ p_estado }, db) =>
    uniqueSorted(db.rows("direcciones").filter((d) => d.estado === p_estado).map((d) => d.municipio)).map((municipio) => ({ municipio })),
  get_colonias_por_municipio: ({ p_estado, p_municipio }, db) =>
    db
      .rows("direcciones")
      .filter((d) => d.estado === p_estado && d.municipio === p_municipio)
      .map(({ colonia, cp }) => ({ colonia, cp })),

  siguiente_folio_poliza: () => ++folios.poliza,
  siguiente_folio: ({ p_tipo }) => {
    const key = norm(p_tipo).includes("MED") ? "MEDICO" : "TALLER";
    folios[key] += 1;
    return `${key === "MEDICO" ? "PM" : "PT"}-${String(folios[key]).padStart(6, "0")}`;
  },

  verificar_poliza_publica: ({ p_constancia }, db) => {
    const p = db.rows("polizas").find((x) => x.constancia === p_constancia);
    if (!p) return null;
    const cliente = db.rows("clientes").find((c) => c.id === p.cliente_id) || {};
    const cobertura = db.rows("coberturas").find((c) => c.id === p.cobertura_id) || {};
    const vehiculo = db.rows("vehiculos_amis").find((v) => v.id === p.vehiculo_amis_id) || {};
    return {
      constancia: p.constancia,
      numero_poliza: p.numero_poliza,
      estatus: p.estatus,
      fecha_inicio: p.fecha_inicio,
      fecha_fin: p.fecha_fin,
      asegurado: `${cliente.nombre ?? ""} ${cliente.apellido ?? ""}`.trim(),
      cobertura: cobertura.nombre,
      vehiculo: `${vehiculo.marca ?? ""} ${vehiculo.tipo ?? ""} ${p.anio ?? ""}`.trim(),
      placas: p.placas,
    };
  },
  verificar_pagos_poliza: ({ p_constancia }, db) => {
    const p = db.rows("polizas").find((x) => x.constancia === p_constancia);
    if (!p) return [];
    return db
      .rows("pagos")
      .filter((pg) => pg.poliza_id === p.id)
      .map(({ num_cuota, monto, fecha_vencimiento, fecha_pago, estatus }) => ({ num_cuota, monto, fecha_vencimiento, fecha_pago, estatus }));
  },

  adeudos_previos: adeudosPrevios,
  liberacion_adeudo_actual: ({ p_num_serie, p_cliente_id }, db) =>
    db
      .rows("liberaciones_adeudo")
      .filter((l) => (p_num_serie && norm(l.num_serie) === norm(p_num_serie)) || (p_cliente_id && l.cliente_id === p_cliente_id))
      .sort((a, b) => String(b.solicitado_at).localeCompare(String(a.solicitado_at)))[0] ?? null,
  solicitar_liberacion_adeudo: ({ p_num_serie, p_cliente_id, p_motivo }, db) => {
    const deudas = adeudosPrevios({ p_num_serie, p_cliente_id }, db);
    const [row] = db.insertRows("liberaciones_adeudo", {
      num_serie: p_num_serie,
      cliente_id: p_cliente_id,
      motivo: p_motivo,
      monto_adeudo: deudas.reduce((s, d) => s + Number(d.monto), 0),
      polizas_adeudo: deudas.length,
      estatus: "SOLICITADA",
      solicitado_at: new Date().toISOString(),
    });
    return row.id;
  },
  resolver_liberacion_adeudo: ({ p_id, p_aprobar, p_nota }, db) => {
    const row = db.rows("liberaciones_adeudo").find((l) => l.id === p_id);
    if (!row) throw new Error("Solicitud no encontrada");
    Object.assign(row, { estatus: p_aprobar ? "APROBADA" : "RECHAZADA", nota: p_nota, resuelto_at: new Date().toISOString() });
    db.persist();
    return true;
  },

  cancelar_poliza_amparo: ({ p_id, p_motivo }, db) => {
    const p = db.rows("polizas_amparo").find((x) => x.id === p_id);
    if (!p) throw new Error("Póliza no encontrada");
    Object.assign(p, { cancelada: true, cancelada_motivo: p_motivo });
    db.persist();
    return true;
  },

  subir_comprobante_efectivo_corte: ({ p_entrega_id, p_comprobante_url }, db) => {
    const e = db.rows("corte_efectivo_entrega").find((x) => x.id === p_entrega_id);
    if (e) Object.assign(e, { comprobante_url: p_comprobante_url, estatus_revision: "PENDIENTE" });
    db.persist();
    return true;
  },
};

/** Edge functions (supabase.functions.invoke) used by the admin screens. */
export const functions = {
  "actualizar-password": ({ user_id, password, email }, db) => {
    const user = db.rows("auth_users").find((u) => u.id === user_id);
    if (!user) throw new Error("Usuario no encontrado");
    if (password) user.password = password;
    if (email) user.email = email;
    db.persist();
    return { ok: true };
  },
  "notificar-ajustador": () => ({ ok: true, demo: true, fecha: today() }),
};
