// Lógica compartida de cuotas AMPARO: cómo se arma la lista de cuotas
// de una póliza (reales de pagos_amparo + la cuota propia "virtual") y
// cómo se interpreta cada una (cajón PENDIENTE/RECIBIDO/APLICADO, monto,
// fecha). La usan /pagos (PagosOperador) y el reporte de comisiones del
// administrador, para que ambos cuenten los cobros exactamente igual.

const n = (v) => parseFloat(v) || 0;

// Póliza cancelada: AMPARO (cancelar_poliza_amparo, con motivo) o AURA
// (estatus copiado en poliza_aura_estatus). Sus cuotas PENDIENTES ya no
// salen en el corte ni se pueden cobrar; lo ya cobrado queda de histórico.
// VENCIDA no cuenta aquí — no es una cancelación.
export const ESTATUS_AURA_CANCELADA = ["CANCELADA", "ANULADA", "ELIMINADA"];

export function polizaCancelada(p) {
  return (
    !!p?.cancelada || ESTATUS_AURA_CANCELADA.includes(p?.poliza_aura_estatus)
  );
}

// Texto corto para el distintivo: "CANCELADA" o el estatus de AURA.
export function etiquetaCancelada(p) {
  return p?.cancelada ? "CANCELADA" : p?.poliza_aura_estatus;
}

// Formas de las que puede salir el dinero de un vale (comisiones_amparo.
// pagado_con) — las mismas columnas del corte.
export const PAGADO_CON_OPCIONES = [
  { k: "EFECTIVO", label: "Efectivo" },
  { k: "CHEQUE", label: "Transf. / Dep." },
  { k: "TDC", label: "T. Crédito/Déb." },
];
const CAMPO_PAGADO_CON = { EFECTIVO: "efectivo", CHEQUE: "cheque", TDC: "tdc" };

// La opción que corresponde a como se cobró la cuota del vale (la de mayor
// parte en un pago mixto) — es la que se preselecciona al capturarlo.
export function pagadoConSugerido(k) {
  const partes = valePorMetodo({ ...k, pagado_con: null, monto: n(k?.monto) || 1 });
  return Object.entries(CAMPO_PAGADO_CON).reduce((mejor, [clave, campo]) =>
    partes[campo] > partes[CAMPO_PAGADO_CON[mejor]] ? clave : mejor,
  "EFECTIVO");
}

// De qué forma de pago sale un vale (comisión) en el corte. Si al capturarlo
// se eligió (pagado_con), todo sale de ahí. Si no (vales anteriores a
// 2026-11-27), de la misma con la que se cobró la cuota de esa comisión.
// El cobro está en pagos_amparo
// (cuotas 2+ y la cuota 1 "pago tardío") o, si ahí no hay, en la propia
// polizas_amparo (cuota 1, o num_cuota_pago de un registro parcial).
// `k` = fila de comisiones_amparo con polizas_amparo(efectivo, cheque, tdc,
// registro_parcial, num_cuota_pago, pagos_amparo(num_cuota, efectivo,
// cheque, tdc)). Pago mixto: sale primero del efectivo, luego de
// cheque/dep. y al final de TDC. Si no se sabe cómo se cobró (cuota AURA
// que nunca se completó aquí), sale del efectivo: el vale se paga de caja.
export function valePorMetodo(k) {
  const p = k?.polizas_amparo ?? {};
  const monto = n(k?.monto);
  const elegido = CAMPO_PAGADO_CON[k?.pagado_con];
  if (elegido) return { efectivo: 0, cheque: 0, tdc: 0, [elegido]: monto };
  const cuota = (p.pagos_amparo ?? []).find(
    (c) => c.num_cuota === k.num_cuota,
  );
  const cuotaPropia = p.registro_parcial ? (p.num_cuota_pago ?? 1) : 1;
  const cobrado = (x) => n(x?.efectivo) + n(x?.cheque) + n(x?.tdc);
  const fuente =
    cobrado(cuota) > 0 ? cuota : k?.num_cuota === cuotaPropia ? p : null;

  const out = { efectivo: 0, cheque: 0, tdc: 0 };
  let resto = monto;
  if (cobrado(fuente) > 0) {
    for (const m of ["efectivo", "cheque", "tdc"]) {
      const parte = Math.min(resto, n(fuente[m]));
      out[m] = parte;
      resto -= parte;
    }
  }
  out.efectivo += resto;
  return out;
}

// Columnas que necesita valePorMetodo() al consultar comisiones_amparo.
export const SELECT_POLIZA_VALE =
  "efectivo, cheque, tdc, registro_parcial, num_cuota_pago, pagos_amparo(num_cuota, efectivo, cheque, tdc)";

export const ESTATUS_META = {
  PENDIENTE: {
    label: "Pendiente",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
  },
  RECIBIDO: {
    label: "Recibido — por aplicar",
    cls: "bg-blue-50 text-blue-700 border-blue-200",
  },
  APLICADO: {
    label: "Aplicado",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
};

// La cuota que se capturó directo en polizas_amparo (prima_primer_pago +
// efectivo/cheque/tdc/pol_pend_pago) — cuota 1 de una póliza completa, o
// la cuota num_cuota_pago de un registro parcial ("No tengo la póliza")
// — nunca vive en pagos_amparo. Aquí solo se representa de solo lectura
// para que "Pagos" sea el historial completo; no se duplica el dato ni
// se puede editar desde esta vista (se edita vía Completar).
export const VIRTUAL_META = {
  PENDIENTE: {
    label: "Pendiente",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
  },
  APLICADO: {
    label: "Cobrado al vender",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
};
export function cuotaPropiaVirtual(p) {
  const cobrado = n(p.efectivo) + n(p.cheque) + n(p.tdc);
  const numCuota = p.registro_parcial ? (p.num_cuota_pago ?? 1) : 1;
  return {
    id: `virtual-${numCuota}-${p.id}`,
    poliza_amparo_id: p.id,
    num_cuota: numCuota,
    prima_total: p.prima_primer_pago,
    prima_neta: p.prima_primer_pago_neta,
    fecha_vencimiento: p.fecha_emision,
    fecha_recibido: cobrado > 0 ? p.fecha_emision : null,
    estatus: cobrado > 0 ? "APLICADO" : "PENDIENTE",
    comprobante_url: p.comprobante_cheque_url || p.comprobante_tdc_url || null,
    pago_aura_id: null,
    polizas_amparo: p,
    _virtual: true,
  };
}

// Pagos de AURA: el estatus real vive en la tabla `pagos` de AURA — aquí
// solo se lee (nunca se copia ni se modifica). Se traduce a mi mismo cajón
// PENDIENTE/RECIBIDO/APLICADO solo para que los filtros de esta tabla
// funcionen igual con ambos tipos de fila, pero la ETIQUETA que se muestra
// usa las palabras propias de AURA para no mezclar dos vocabularios.
export const AURA_BUCKET = {
  PENDIENTE: "PENDIENTE",
  ADEUDO: "RECIBIDO",
  PAGADO: "APLICADO",
};
export const AURA_META = {
  PENDIENTE: {
    label: "Pendiente (AURA)",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
  },
  ADEUDO: {
    label: "Adeudo (AURA)",
    cls: "bg-blue-50 text-blue-700 border-blue-200",
  },
  PAGADO: {
    label: "Pagado (AURA)",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
};

// El cobro de una cuota AURA se RECIBE en AURA (Pagos → recepción): ahí
// queda el monto y la fecha. En AMPARO solo se completa cómo se pagó
// (folio, forma de pago, comprobantes, endoso). Esto dice si AURA ya lo
// recibió — sin eso no hay nada que completar en AMPARO todavía.
export function recibidoEnAura(c) {
  const g = c?.pago_aura;
  return (
    !!c?.pago_aura_id &&
    !!g?.fecha_pago &&
    (g.estatus === "PAGADO" || g.estatus === "ADEUDO")
  );
}

// Día en que empezó el puente AURA → AMPARO (primer registro automático).
// Lo cobrado en AURA antes de esa fecha es histórico: no se pide completar
// en AMPARO (son ~390 pagos que nunca pasaron por una caja de AMPARO).
export const INICIO_PUENTE_AURA = "2026-08-12";

// Recibido en AURA desde que existe el puente: esto sí se completa aquí.
export function cobradoEnAura(c) {
  return recibidoEnAura(c) && c.pago_aura.fecha_pago >= INICIO_PUENTE_AURA;
}

// Ya cobrado en AURA pero en AMPARO falta capturar folio / forma de pago:
// hasta que se complete, ese dinero no cuadra en el corte de su día.
const META_POR_COMPLETAR = {
  label: "Cobrado en AURA — por completar",
  cls: "bg-orange-50 text-orange-700 border-orange-200",
};

export function infoFila(c, p) {
  // ── Cuota 1 que quedó como "pól. pend. pago" al emitir (no se cobró ese
  //    día). Aplica IGUAL a AURA y a cualquier otra aseguradora. El cobro
  //    se registra aparte con "Registrar cobro" y entra al corte del día en
  //    que el cliente vino a pagar; el corte de emisión sigue mostrándola
  //    como pendiente. No se usa el estatus de AURA para nada de esto.
  const esCuota1 = (c.num_cuota ?? 1) === 1 && !p?.registro_parcial;
  if (esCuota1 && n(p?.pol_pend_pago) > 0) {
    const cobrado = n(c.efectivo) + n(c.cheque) + n(c.tdc);
    const yaCobrado =
      !c._virtual &&
      (cobrado > 0 || c.estatus === "RECIBIDO" || c.estatus === "APLICADO");
    if (yaCobrado) {
      return {
        esAura: !!c.pago_aura_id,
        // El folio/monto de esta cuota los capturó a mano un operador
        // (no vienen sincronizados de AURA), aunque quede ligada a un
        // pago_aura_id — debe poder reabrirse para corregirla.
        _capturaLocal: true,
        bucket: c.estatus === "APLICADO" ? "APLICADO" : "RECIBIDO",
        meta: {
          label: "Cobrado",
          cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
        },
        primaTotal: cobrado || p.pol_pend_pago,
        primaNeta: c.prima_neta ?? null,
        fecha: c.fecha_recibido,
        vence: p.fecha_corte,
      };
    }
    // AURA ya recibió el pago: queda "por completar" con su fecha y monto.
    if (cobradoEnAura(c)) {
      return {
        esAura: true,
        _porCompletarAura: true,
        // Mismo cajón que una cuota 2+ cobrada en AURA (ver más abajo).
        bucket: AURA_BUCKET[c.pago_aura.estatus],
        meta: META_POR_COMPLETAR,
        primaTotal: c.pago_aura.monto ?? p.pol_pend_pago,
        primaNeta: null,
        fecha: c.pago_aura.fecha_pago,
        vence: p.fecha_corte,
      };
    }
    return {
      esAura: !!c.pago_aura_id,
      _saldoPendiente: true,
      bucket: "PENDIENTE",
      meta: {
        label: "Pendiente de pago",
        cls: "bg-amber-50 text-amber-700 border-amber-200",
      },
      primaTotal: p.pol_pend_pago,
      primaNeta: null,
      fecha: null,
      vence: p.fecha_corte,
    };
  }

  if (c._virtual) {
    return {
      esAura: false,
      bucket: c.estatus,
      meta: VIRTUAL_META[c.estatus] ?? VIRTUAL_META.PENDIENTE,
      primaTotal: c.prima_total,
      primaNeta: c.prima_neta,
      fecha: c.fecha_recibido,
      vence: c.fecha_vencimiento,
    };
  }
  if (c.pago_aura_id) {
    // pagos_amparo.estatus solo llega a RECIBIDO/APLICADO desde
    // RegistrarCobroModal: esta cuota (2+, "pago subsecuente") ya la
    // cobró a mano un operador AMPARO, con su propio folio/forma de
    // pago/fecha — no depende del estatus en vivo de AURA. Debe poder
    // reabrirse para corregirla, igual que la cuota 1 "pago tardío".
    if (c.estatus === "RECIBIDO" || c.estatus === "APLICADO") {
      return {
        esAura: true,
        _capturaLocal: true,
        bucket: c.estatus,
        meta: ESTATUS_META[c.estatus],
        primaTotal: n(c.efectivo) + n(c.cheque) + n(c.tdc),
        primaNeta: c.prima_neta ?? null,
        fecha: c.fecha_recibido,
        vence: c.fecha_vencimiento,
      };
    }
    const g = c.pago_aura ?? {};
    // Cuota 2+ ya cobrada en AURA que nadie completó en AMPARO. Antes se
    // mostraba como "Pagado (AURA)" y parecía terminada — por eso se
    // quedaban sin capturar (y fuera del corte de su día).
    const porCompletar = (c.num_cuota ?? 1) > 1 && cobradoEnAura(c);
    return {
      esAura: true,
      _porCompletarAura: porCompletar,
      bucket: AURA_BUCKET[g.estatus] ?? "PENDIENTE",
      meta: porCompletar
        ? META_POR_COMPLETAR
        : (AURA_META[g.estatus] ?? AURA_META.PENDIENTE),
      primaTotal: g.monto,
      primaNeta: null,
      fecha: g.fecha_pago,
      vence: g.fecha_vencimiento,
    };
  }
  return {
    esAura: false,
    bucket: c.estatus,
    meta: ESTATUS_META[c.estatus] ?? ESTATUS_META.PENDIENTE,
    primaTotal: c.prima_total,
    primaNeta: c.prima_neta,
    fecha: c.fecha_recibido,
    vence: c.fecha_vencimiento,
  };
}

// Todas las cuotas de una póliza — las reales de pagos_amparo (incluida
// la cuota 1 enlazada de AURA cuando aplica) más, si falta, la cuota
// propia virtual (cuota 1 de una póliza completa, o num_cuota_pago de un
// registro parcial — ver arriba).
export function cuotasDePoliza(p) {
  const reales = (p.pagos_amparo ?? []).map((c) => ({
    ...c,
    polizas_amparo: p,
    _info: infoFila(c, p),
  }));
  if (p.poliza_id) return reales;
  const numCuotaPropia = p.registro_parcial ? (p.num_cuota_pago ?? 1) : 1;
  if (reales.some((c) => c.num_cuota === numCuotaPropia)) return reales;
  const virtual = cuotaPropiaVirtual(p);
  return [{ ...virtual, _info: infoFila(virtual, p) }, ...reales];
}
