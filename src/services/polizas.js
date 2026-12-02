import { supabase } from "../supabaseClient";
import { traerTodoConError } from "../utils/supabasePaginado";
import { EMPRESA } from "../components/pdf/mockData";
import { mockCoberturas, mockCondiciones } from "../components/pdf/mockData";
import { obtenerPrimaAura } from "./primaAura";
import { hoyISO } from "../utils/fecha";
import { desglosePrimaCobertura } from "./configuracion";

// Resuelve una cobertura activa por prima_total cuando no se pasó cobertura_id
// explícito (flujo legacy / borradores viejos). Puede haber MÁS DE UNA cobertura
// activa con la misma prima_total (p. ej. la global $2,500 y la propia de una
// oficina); por eso NO se usa .single() (rompería) y se prioriza:
//   1. la cobertura propia de la oficina (oficina_id = oficinaId)
//   2. la cobertura global (oficina_id NULL)
//   3. cualquiera, como último recurso
async function resolverCoberturaPorPrima(primaTotal, oficinaId = null) {
  if (primaTotal == null) return null;
  const { data } = await supabase
    .from('coberturas')
    .select('id, nombre, oficina_id')
    .eq('prima_total', primaTotal)
    .eq('activa', true);
  const lista = data ?? [];
  return (
    lista.find(c => oficinaId != null && c.oficina_id === oficinaId) ??
    lista.find(c => c.oficina_id == null) ??
    lista[0] ??
    null
  );
}

// Convierte cobertura_rubros de la BD al formato que espera Coberturas.jsx
function rubrosACoberturasPDF(rubros = []) {
  if (!rubros || rubros.length === 0) return mockCoberturas;
  const sorted = [...rubros].sort((a, b) => a.orden - b.orden);
  const result = [];
  let actual = null;
  for (const r of sorted) {
    if (!r.es_sublimite) {
      actual = {
        id:            r.id,
        nombre:        r.rubro,
        sumaAsegurada: r.monto_maximo || '',
        deduciblePct:  '',
        deducibleMax:  '',
        prima:         Number(r.prima_neta) || 0,
        subCoberturas: [],
      };
      result.push(actual);
    } else if (actual) {
      actual.subCoberturas.push({
        numero:   actual.subCoberturas.length + 1,
        concepto: r.rubro,
        monto:    r.monto_maximo || '',
      });
    }
  }
  return result.length > 0 ? result : mockCoberturas;
}

// ── Número en letras (español) ─────────────────────────────────────────────
const _UNI = ['','UN','DOS','TRES','CUATRO','CINCO','SEIS','SIETE','OCHO','NUEVE',
  'DIEZ','ONCE','DOCE','TRECE','CATORCE','QUINCE','DIECISÉIS','DIECISIETE','DIECIOCHO','DIECINUEVE'];
const _DEC = ['','','VEINTE','TREINTA','CUARENTA','CINCUENTA','SESENTA','SETENTA','OCHENTA','NOVENTA'];
const _CEN = ['','CIENTO','DOSCIENTOS','TRESCIENTOS','CUATROCIENTOS','QUINIENTOS',
  'SEISCIENTOS','SETECIENTOS','OCHOCIENTOS','NOVECIENTOS'];

function _grupo(n) {
  if (n === 0) return '';
  if (n === 100) return 'CIEN';
  if (n < 20) return _UNI[n];
  if (n < 100) {
    const u = n % 10, d = Math.floor(n / 10);
    if (n < 30) return u === 0 ? 'VEINTE' : 'VEINTI' + _UNI[u];
    return _DEC[d] + (u ? ' Y ' + _UNI[u] : '');
  }
  const c = Math.floor(n / 100), r = n % 100;
  return _CEN[c] + (r ? ' ' + _grupo(r) : '');
}

export function numeroALetras(n) {
  n = Math.round(n * 100) / 100;
  const entero = Math.floor(n);
  const cts = Math.round((n - entero) * 100);
  if (entero === 0) return 'CERO PESOS ' + String(cts).padStart(2,'0') + '/100 M.N.';
  const M = Math.floor(entero / 1_000_000);
  const K = Math.floor((entero % 1_000_000) / 1_000);
  const R = entero % 1_000;
  let t = '';
  if (M) t += M === 1 ? 'UN MILLÓN ' : _grupo(M) + ' MILLONES ';
  if (K) t += K === 1 ? 'MIL ' : _grupo(K) + ' MIL ';
  if (R) t += _grupo(R) + ' ';
  return (t + 'PESOS ' + String(cts).padStart(2,'0') + '/100 M.N.').trim();
}

// ── Formato fecha DD/MM/YYYY ───────────────────────────────────────────────
function fmtFecha(str) {
  if (!str) return '';
  const d = new Date(str + 'T12:00:00');
  return d.toLocaleDateString('es-MX', { day:'2-digit', month:'2-digit', year:'numeric' });
}

// ── Generar constancia ─────────────────────────────────────────────────────
// Formato: 01 + año(2) + oficina(2) + seq_global(8) - versión_vehiculo(2)
// Ejemplo: 01 26 01 00000001 - 01  →  0126010000000101-01
function generarConstancia(fecha, seqGlobal, seqVehiculo, oficinaId) {
  const yy   = String(fecha.getFullYear()).slice(-2);
  const ofic = String(oficinaId || 1).padStart(2, '0');
  return `01${yy}${ofic}${String(seqGlobal).padStart(8,'0')}-${String(seqVehiculo).padStart(2,'0')}`;
}

// ── Estatus efectivo según fecha_fin ──────────────────────────────────────
// El campo `estatus` en BD es estático; esta función lo recalcula en tiempo real.
// CANCELADA es permanente y nunca se sobreescribe.
export function calcularEstatus(dbEstatus, fechaFin) {
  // Estatus definitivos puestos explícitamente en la BD — nunca sobreescribir
  if (dbEstatus === 'CANCELADA' || dbEstatus === 'VENCIDA' || dbEstatus === 'ANULADA' || dbEstatus === 'ELIMINADA') {
    return dbEstatus;
  }
  // Para los demás, calcular dinámicamente según fecha_fin
  if (!fechaFin) return dbEstatus ?? 'VIGENTE';
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const fin = new Date(fechaFin + 'T00:00:00');
  if (fin < hoy) return 'VENCIDA';
  const dias = Math.floor((fin - hoy) / 86_400_000);
  if (dias <= 30) return 'POR VENCER';
  return 'VIGENTE';
}

// ── Cuotas por forma de pago ───────────────────────────────────────────────
const _PRECIO = {
  normal: {
    "CONTADO":     { primerPago: 2500.00, pagoSubs: 0,      nSubs: 0 },
    "4 PARCIALES": { primerPago:  799.00, pagoSubs: 625.00, nSubs: 3 },
  },
  gestor: {
    "CONTADO":     { primerPago: 2200.00, pagoSubs: 0,      nSubs: 0 },
    "4 PARCIALES": { primerPago:  550.00, pagoSubs: 550.00, nSubs: 3 },
  },
};

// pagos: { primerPago, pagoSubs, nSubs } — si se pasa, se usa directamente (pricing desde DB)
// Si no se pasa, se usa la matriz _PRECIO (backward compat)
export async function generarCuotasPoliza(polizaId, formaPago, primaTotal, fechaInicio, esGestor, pagos = null) {
  if (!fechaInicio) return;
  let primerPago, pagoSubs, nSubs;
  if (pagos) {
    ({ primerPago, pagoSubs, nSubs } = pagos);
  } else {
    const tier   = esGestor ? 'gestor' : 'normal';
    const precio = _PRECIO[tier][formaPago] ?? _PRECIO[tier]['CONTADO'];
    primerPago = precio.primerPago;
    pagoSubs   = precio.pagoSubs;
    nSubs      = precio.nSubs;
  }
  const inicio = new Date(fechaInicio + 'T12:00:00');
  const nTotal = formaPago === '4 PARCIALES' ? 1 + nSubs : 1;
  const cuotas = [];
  for (let i = 0; i < nTotal; i++) {
    const d = new Date(inicio);
    d.setDate(d.getDate() + i * 7);
    cuotas.push({
      poliza_id:         polizaId,
      num_cuota:         i + 1,
      monto:             i === 0 ? primerPago : pagoSubs,
      fecha_vencimiento: d.toISOString().split('T')[0],
    });
  }
  // Nunca se regeneran cuotas encima de pagos reales: si la póliza ya tiene
  // algún pago cobrado (ADEUDO/PAGADO) se detiene — borrarlos perdería el
  // registro del cobro. Solo se limpian cuotas PENDIENTE de un intento previo.
  const { data: previas, error: ePrev } = await supabase
    .from('pagos').select('id, estatus').eq('poliza_id', polizaId);
  if (ePrev) throw ePrev;
  if ((previas ?? []).some((p) => p.estatus !== 'PENDIENTE')) {
    throw new Error('Esta póliza ya tiene pagos registrados; no se pueden regenerar sus cuotas.');
  }
  if ((previas ?? []).length > 0) {
    const { error: eDel } = await supabase
      .from('pagos').delete().eq('poliza_id', polizaId).eq('estatus', 'PENDIENTE');
    if (eDel) throw eDel;
  }
  const { error } = await supabase.from('pagos').insert(cuotas);
  if (error) throw error;
}

// ── Guardar cotización como borrador ──────────────────────────────────────
export async function guardarCotizacion({ form, total, enLetras, usuario }) {
  // Usar coberturaId del form si existe (nuevo flujo con selección de cobertura)
  // Fallback: lookup por prima_total (flujo legacy)
  let coberturaId = form.coberturaId ?? null;
  let coberturaNombre = form.coberturaData?.nombre ?? null;
  if (!coberturaId) {
    const cob = await resolverCoberturaPorPrima(total, usuario?.oficinas?.id ?? null);
    coberturaId = cob?.id ?? null;
    coberturaNombre = coberturaNombre ?? cob?.nombre ?? null;
  } else if (!coberturaNombre) {
    const { data: cob } = await supabase.from('coberturas').select('nombre').eq('id', coberturaId).maybeSingle();
    coberturaNombre = cob?.nombre ?? null;
  }

  const { data, error } = await supabase
    .from('polizas')
    .insert({
      numero_poliza:      `BORR-${Date.now()}`,
      cliente_id:         form.clienteId,
      vendedor_id:        form.vendedorId || null,
      vehiculo_amis_id:   form.vehiculoAmisId || null,
      anio:               parseInt(form.modelo) || null,
      placas:             form.placas?.toUpperCase() || null,
      num_serie:          form.serie?.toUpperCase() || null,
      num_motor:          form.motor?.toUpperCase() || null,
      capacidad:          '4 OCUPANTES',
      uso:                'SERVICIO PUBLICO',
      tipo_servicio:      'TAXI',
      aseguradora:        'AURA S.A. DE C.V.',
      tipo_poliza:        coberturaNombre ?? 'TAXI BÁSICA 2500',
      cobertura_id:       coberturaId,
      forma_pago:         form.formaPago,
      fecha_inicio:       form.fechaInicio || null,
      conductor_habitual: form.conductorHabitual || null,
      conductor_sexo:     form.conductorSexo || null,
      conductor_edad:     form.conductorEdad || null,
      ...(form.concesionario != null ? { concesionario_id: form.concesionario } : {}),
      canal_origen:       form.canalOrigen || null,
      estatus:            'GUARDADO',
      creado_por:         usuario?.id || null,
      oficina_id:         usuario?.oficinas?.id || null,
      en_letras:          enLetras || null,
      notas:              JSON.stringify({ esGestor: form.esGestor ?? false }),
    })
    .select('id')
    .single();
  if (error) throw error;
  return data;
}

// ── Actualizar borrador existente ─────────────────────────────────────────
export async function actualizarCotizacion({ polizaId, form, total, enLetras, usuario }) {
  let coberturaId = form.coberturaId ?? null;
  if (!coberturaId) {
    const cob = await resolverCoberturaPorPrima(total, usuario?.oficinas?.id ?? null);
    coberturaId = cob?.id ?? null;
  }

  const { error } = await supabase
    .from('polizas')
    .update({
      cliente_id:         form.clienteId,
      vendedor_id:        form.vendedorId || null,
      vehiculo_amis_id:   form.vehiculoAmisId || null,
      anio:               parseInt(form.modelo) || null,
      placas:             form.placas?.toUpperCase() || null,
      num_serie:          form.serie?.toUpperCase() || null,
      num_motor:          form.motor?.toUpperCase() || null,
      cobertura_id:       coberturaId,
      forma_pago:         form.formaPago,
      fecha_inicio:       form.fechaInicio || null,
      conductor_habitual: form.conductorHabitual || null,
      conductor_sexo:     form.conductorSexo || null,
      conductor_edad:     form.conductorEdad || null,
      ...(form.concesionario != null ? { concesionario_id: form.concesionario } : {}),
      ...(form.canalOrigen ? { canal_origen: form.canalOrigen } : {}),
      en_letras:          enLetras || null,
      notas:              JSON.stringify({ esGestor: form.esGestor ?? false }),
      actualizado_por:    usuario?.id || null,
      actualizado_at:     new Date().toISOString(),
    })
    .eq('id', polizaId)
    .eq('estatus', 'GUARDADO');
  if (error) throw error;
}

// ── Leer borradores del usuario ───────────────────────────────────────────
export async function fetchCotizacionesGuardadas(usuarioId) {
  const { data, error } = await supabase
    .from('polizas')
    .select(`
      id, forma_pago, fecha_inicio, created_at, notas,
      anio, placas, num_serie, num_motor,
      cliente_id, vendedor_id, concesionario_id, vehiculo_amis_id,
      conductor_habitual, conductor_sexo, conductor_edad, canal_origen,
      clientes(nombre, apellido),
      vendedores(nombre, apellido),
      coberturas(nombre, prima_total),
      vehiculos_amis(id, cve, marca, tipo, dc, dl)
    `)
    .eq('estatus', 'GUARDADO')
    .eq('creado_por', usuarioId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

// ── Verificar si una constancia ya existe ────────────────────────────────
export async function verificarConstanciaExistente(constancia) {
  const { data } = await supabase
    .from('polizas')
    .select('constancia, fecha_inicio, clientes(nombre, apellido)')
    .eq('constancia', constancia.trim().toUpperCase())
    .not('estatus', 'in', '("GUARDADO","SUBSECUENTE")')
    .maybeSingle();
  return data ?? null;
}

// ── Borrado lógico ────────────────────────────────────────────────────────
// Una póliza NUNCA se borra físicamente de la BD (un borrado arrastraba en
// cascada su historial de endosos, sus pagos y su registro de corte — así
// se perdió la primera emisión de 01250100001097-02). "Eliminar" = marcarla
// ELIMINADA: deja de verse en todas las listas (todas filtran por estatus
// válidos) pero queda el registro y su número sigue ocupado. La BD además
// rechaza cualquier DELETE sobre polizas
// (archivos_apoyo/migracion_polizas_sin_borrado_fisico.sql).
async function marcarPolizaEliminada(id, { soloSiEstatus = null, eliminadoPor = null } = {}) {
  let q = supabase
    .from('polizas')
    .update({
      estatus:         'ELIMINADA',
      actualizado_por: eliminadoPor || null,
      actualizado_at:  new Date().toISOString(),
    })
    .eq('id', id);
  if (soloSiEstatus) q = q.in('estatus', soloSiEstatus);
  const { error } = await q;
  if (error) throw error;
}

// ── Eliminar borrador ─────────────────────────────────────────────────────
export async function eliminarCotizacion(id, eliminadoPor = null) {
  await marcarPolizaEliminada(id, { soloSiEstatus: ['GUARDADO'], eliminadoPor });
}

// ── Crear póliza subsecuente (constancia reservada) ───────────────────────
// Hereda cliente y cobertura de la póliza cancelada. Genera constancia real.
export async function crearPolizaSubsecuente({ polizaOriginalId, clienteId, coberturaId, oficina_id, creadoPor = null }) {
  const hoy = new Date();
  const fin = new Date(hoy);
  fin.setFullYear(fin.getFullYear() + 1);

  const { data: nueva, error: e1 } = await supabase
    .from('polizas')
    .insert({
      numero_poliza: `SUBS-${Date.now()}`,
      cliente_id:    clienteId,
      cobertura_id:  coberturaId,
      estatus:       'SUBSECUENTE',
      fecha_inicio:  hoy.toISOString().split('T')[0],
      fecha_fin:     fin.toISOString().split('T')[0],
      oficina_id:    oficina_id || null,
      creado_por:    creadoPor || null,
      notas:         JSON.stringify({ polizaOrigenId: polizaOriginalId }),
    })
    .select('id')
    .single();
  if (e1) throw e1;

  try {
    // Folio real desde la secuencia (ver nota en emitirPoliza) — nunca se
    // repite aunque después se borren filas.
    const { data: globalSeq, error: eSeq } = await supabase.rpc('siguiente_folio_poliza');
    if (eSeq) throw eSeq;

    const constancia = generarConstancia(hoy, globalSeq ?? 1, 1, oficina_id);

    const { error: e2 } = await supabase
      .from('polizas')
      .update({ constancia, numero_poliza: constancia })
      .eq('id', nueva.id);
    if (e2) throw e2;

    return { id: nueva.id, constancia };
  } catch (err) {
    // Se marca ELIMINADA (no se borra): queda rastro del intento fallido.
    try {
      await marcarPolizaEliminada(nueva.id, { eliminadoPor: creadoPor });
    } catch {
      /* no bloquea el flujo principal */
    }
    throw err;
  }
}

// ── Leer pólizas subsecuentes/renovaciones pendientes de un operador ─────
// Incluye tanto las SUBSECUENTE (constancia reservada tras una cancelación)
// como las RENOVACION que quedaron a medias (p. ej. si se recargó la página
// durante el wizard) para que el operador pueda retomarlas o pedir su borrado.
export async function fetchPolizasSubsecuentes(usuarioId) {
  const { data, error } = await supabase
    .from('polizas')
    .select(`
      id, constancia, numero_poliza, estatus, fecha_inicio, fecha_fin, created_at,
      cliente_id, notas,
      clientes(id, nombre, apellido),
      coberturas(id, nombre, prima_neta, recargo, prima_total, duracion_meses,
        cobertura_rubros(id, rubro, prima_neta, monto_maximo, es_sublimite, orden))
    `)
    .in('estatus', ['SUBSECUENTE', 'RENOVACION'])
    .eq('creado_por', usuarioId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

// ── Leer pólizas incompletas de todas las oficinas (administración) ──────
// Renovaciones/subsecuentes que nunca se terminaron de emitir. No aparecen
// en ninguna otra vista porque su estatus no está en la lista "normal".
export async function fetchPolizasIncompletas() {
  const { data, error } = await supabase
    .from('polizas')
    .select(`
      id, constancia, numero_poliza, estatus, fecha_inicio, fecha_fin, created_at,
      cliente_id, oficina_id, creado_por,
      clientes(nombre, apellido),
      oficinas(id, nombre),
      coberturas(nombre, prima_total),
      usuarios!polizas_creado_por_fkey(nombre, apellido)
    `)
    .in('estatus', ['SUBSECUENTE', 'RENOVACION'])
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

// ── Eliminar una póliza incompleta (solo administración) ─────────────────
// Borrado LÓGICO (estatus ELIMINADA), nunca físico. Además se niega si la
// póliza ya tuvo cualquier movimiento (endosos, pagos, registro de corte):
// eso significa que no es "una renovación a medias" sino una póliza que sí
// existió — p. ej. una emitida y cancelada — y su historial debe quedar.
export async function eliminarPolizaIncompleta(id, eliminadoPor = null) {
  const { data: p, error: e0 } = await supabase
    .from('polizas')
    .select('estatus')
    .eq('id', id)
    .single();
  if (e0) throw e0;
  if (!['RENOVACION', 'SUBSECUENTE'].includes(p.estatus)) {
    throw new Error(
      'Solo se pueden eliminar pólizas incompletas (renovación o subsecuente).',
    );
  }
  const [hist, pags, cof] = await Promise.all([
    supabase.from('polizas_historial').select('id', { count: 'exact', head: true }).eq('poliza_id', id),
    supabase.from('pagos').select('id', { count: 'exact', head: true }).eq('poliza_id', id),
    supabase.from('polizas_amparo').select('id', { count: 'exact', head: true }).eq('poliza_id', id),
  ]);
  for (const r of [hist, pags, cof]) if (r.error) throw r.error;
  if ((hist.count ?? 0) + (pags.count ?? 0) + (cof.count ?? 0) > 0) {
    throw new Error(
      'Esta póliza ya tiene movimientos (endosos, pagos o registro en el corte), así que no es una captura a medias: no se puede eliminar.',
    );
  }
  await marcarPolizaEliminada(id, { soloSiEstatus: ['RENOVACION', 'SUBSECUENTE'], eliminadoPor });
}

// ── Emitir póliza ──────────────────────────────────────────────────────────
export async function emitirPoliza({
  polizaId = null,
  clienteId, vendedorId, vehiculoAmisId, anio, serie, numMotor, placas,
  capacidad, uso, tipoServicio, primaNeta, primaTotal,
  formaPago, fechaInicio, enLetras, cpAsegurado, creadoPor,
  conductorHabitual, conductorSexo, conductorEdad, concesionarioId, oficinaId,
  canalOrigen = null,
  esGestor, coberturaId, coberturaNombre = null, pagos = null, numeroManual = null,
}) {
  const ahora   = new Date();
  const horaStr = ahora.toLocaleTimeString('es-MX', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false }) + ' hrs.';

  const inicio = new Date(fechaInicio + 'T12:00:00');
  const fin    = new Date(inicio);
  fin.setFullYear(fin.getFullYear() + 1);
  const fechaFin = fin.toISOString().split('T')[0];

  // Resolver coberturaId por prima_total si no se pasó explícitamente
  let resolvedCoberturaId = coberturaId ?? null;
  let resolvedCoberturaNombre = coberturaNombre;
  if (!resolvedCoberturaId && primaTotal) {
    const cob = await resolverCoberturaPorPrima(primaTotal, oficinaId ?? null);
    resolvedCoberturaId = cob?.id ?? null;
    resolvedCoberturaNombre = resolvedCoberturaNombre ?? cob?.nombre ?? null;
  } else if (!resolvedCoberturaNombre && resolvedCoberturaId) {
    const { data: cob } = await supabase.from('coberturas').select('nombre').eq('id', resolvedCoberturaId).maybeSingle();
    resolvedCoberturaNombre = cob?.nombre ?? null;
  }

  const camposBase = {
    cliente_id:         clienteId,
    vendedor_id:        vendedorId || null,
    vehiculo_amis_id:   vehiculoAmisId || null,
    anio:               parseInt(anio) || null,
    placas:             placas?.toUpperCase() || null,
    num_serie:          serie?.toUpperCase() || null,
    num_motor:          numMotor?.toUpperCase() || null,
    capacidad:          capacidad || '4 OCUPANTES',
    uso:                uso || 'SERVICIO PUBLICO',
    tipo_servicio:      tipoServicio || 'TAXI',
    aseguradora:        'AURA S.A. DE C.V.',
    tipo_poliza:        resolvedCoberturaNombre ?? 'TAXI BÁSICA 2500',
    cobertura_id:       resolvedCoberturaId,
    forma_pago:         formaPago,
    fecha_inicio:       fechaInicio,
    fecha_fin:          fechaFin,
    hora_inicio:        '12:00:00 hrs.',
    hora_fin:           '12:00:00 hrs.',
    emision_hora:       horaStr,
    descuento:          0,
    recargo:            0,
    en_letras:          enLetras,
    cp_asegurado:       cpAsegurado || null,
    uso_tarifario:      '15',
    conductor_habitual: conductorHabitual || null,
    conductor_sexo:     conductorSexo || null,
    conductor_edad:     conductorEdad || null,
    ...(concesionarioId != null ? { concesionario_id: concesionarioId } : {}),
    ...(canalOrigen ? { canal_origen: canalOrigen } : {}),
    estatus:            'VIGENTE',
    oficina_id:         oficinaId || null,
  };

  const SELECT_FULL = `
    *,
    clientes(id, nombre, apellido, rfc, curp, telefono, email, direccion, calle, numero_ext, numero_int, colonia, ciudad, estado, cp),
    vendedores(id, nombre, apellido, codigo),
    concesionarios(id, nombre, apellido1, apellido2),
    oficinas(id, nombre),
    usuarios!polizas_creado_por_fkey(id_muestra),
    vehiculos_amis(id, cve, mr, marca, tipo, dc, dl, anio),
    coberturas(nombre, prima_neta, recargo, prima_total, cobertura_rubros(id, rubro, prima_neta, monto_maximo, es_sublimite, orden))
  `;

  // ── Registrar automáticamente en el corte diario (polizas_amparo) ────────
  // Solo se llenan los datos que ya se conocen al emitir. Lo que solo se
  // sabe al cobrar en caja (folio físico, vale, efectivo/cheque/tdc,
  // autorización, documentos recibidos, observaciones) queda pendiente
  // — completado=false — para que se termine de capturar después desde
  // /corte con el botón "Completar". No debe tumbar la emisión si falla.
  async function registrarEnCorte(finalPoliza) {
    try {
      const cliente  = finalPoliza.clientes   ?? {};
      const vendedor = finalPoliza.vendedores ?? {};
      const asegurado_nombre =
        [cliente.nombre, cliente.apellido].filter(Boolean).join(' ').trim() || null;
      const vendedor_nombre =
        vendedor.id && vendedor.id !== 1
          ? [vendedor.nombre, vendedor.apellido].filter(Boolean).join(' ').trim()
          : 'AMPARO';
      const hoyIso = hoyISO();

      // Prima anual/neta y 1er pago total/neta se leen de AURA con el
      // mismo cálculo que usa el recibo PDF oficial (calcularImportesRecibo)
      // — es la fuente de verdad; si por lo que sea falla, se cae a los
      // valores que ya traía esta función para no tumbar la emisión.
      let primaAura = null;
      try {
        primaAura = await obtenerPrimaAura(finalPoliza.id);
      } catch (e) {
        console.error('No se pudo leer la prima de AURA para el corte:', e);
      }

      const { error } = await supabase.from('polizas_amparo').upsert({
        poliza_id:         finalPoliza.id,
        fecha_corte:       hoyIso,
        aseguradora:       'AURA',
        numero_poliza:     finalPoliza.constancia || finalPoliza.numero_poliza,
        fecha_emision:     hoyIso,
        vigencia_inicio:   finalPoliza.fecha_inicio,
        vigencia_fin:      finalPoliza.fecha_fin,
        asegurado_nombre,
        asegurado_nombre_pila:      cliente.nombre || null,
        asegurado_apellido_paterno: (cliente.apellido || '').split(' ')[0] || null,
        asegurado_apellido_materno: (cliente.apellido || '').split(' ').slice(1).join(' ') || null,
        telefono:          cliente.telefono || null,
        vendedor_id:       vendedor.id ?? 1,
        vendedor_nombre,
        placas:            finalPoliza.placas || null,
        num_serie:         finalPoliza.num_serie || null,
        // AURA solo emite pólizas de taxi de servicio público.
        tipo:              'TAXI',
        uso:               'SERVICIO',
        servicio:          'PUBLICO',
        cobertura:         resolvedCoberturaNombre ?? finalPoliza.tipo_poliza ?? null,
        forma_pago:        finalPoliza.forma_pago || 'CONTADO',
        prima_anual:            primaAura?.primaAnual          ?? primaTotal ?? 0,
        prima_neta:             primaAura?.primaNetaAnual      ?? primaNeta ?? 0,
        prima_primer_pago:      primaAura?.primaPrimerPago     ?? pagos?.primerPago ?? 0,
        prima_primer_pago_neta: primaAura?.primaPrimerPagoNeta ?? 0,
        // No se asume forma de pago — la operadora debe indicar cómo se
        // cobró (efectivo/cheque/tdc/vale) desde "Completar", igual que
        // con las pólizas capturadas manualmente en /polizas.
        oficina_id:        oficinaId || null,
        creado_por:        creadoPor || null,
        completado:        false,
      }, { onConflict: 'poliza_id' });
      if (error) throw error;
    } catch (err) {
      console.error('No se pudo registrar la póliza en el corte del día:', err);
    }
  }

  let newId;
  let esInsercionNueva = false;

  if (polizaId) {
    // Detectar si es SUBSECUENTE o RENOVACION (constancia pre-asignada — no regenerar)
    const { data: existente, error: eEx } = await supabase
      .from('polizas').select('estatus, notas').eq('id', polizaId).single();
    if (eEx) throw eEx;
    // Solo se puede "emitir encima" de un borrador, una subsecuente o una
    // renovación a medias. Nunca de una póliza ya emitida, cancelada,
    // anulada o eliminada — eso sobrescribiría su registro.
    if (!['GUARDADO', 'SUBSECUENTE', 'RENOVACION'].includes(existente?.estatus)) {
      throw new Error(
        `No se puede emitir sobre esta póliza (estatus ${existente?.estatus ?? 'desconocido'}).`,
      );
    }
    const esSubsecuente = existente?.estatus === 'SUBSECUENTE';
    const esRenovacion  = existente?.estatus === 'RENOVACION';

    // Leer renovacionDeId ANTES de que el update limpie notas
    let renovacionDeId = null;
    if (esRenovacion) {
      try { renovacionDeId = JSON.parse(existente.notas ?? '{}').renovacionDeId ?? null; } catch {
      /* no bloquea el flujo principal */
    }
    }

    const { error: eu } = await supabase
      .from('polizas')
      .update({
        ...camposBase,
        notas:           null,
        actualizado_por: creadoPor || null,
        actualizado_at:  new Date().toISOString(),
      })
      .eq('id', polizaId);
    if (eu) throw eu;
    newId = polizaId;

    if (esSubsecuente || esRenovacion) {
      // Constancia ya está asignada — solo actualizar datos y generar cuotas
      const { data: final, error: ef } = await supabase
        .from('polizas').update({ estatus: 'VIGENTE' }).eq('id', newId)
        .select(SELECT_FULL).single();
      if (ef) throw ef;
      await generarCuotasPoliza(newId, formaPago, primaTotal, fechaInicio, esGestor ?? false, pagos);
      // Si es renovación: solo marcar la póliza anterior como VENCIDA si ya expiró.
      // Si aún está dentro de su vigencia (renovación anticipada), no se toca — expirará
      // naturalmente en su fecha_fin y calcularEstatus la mostrará como VENCIDA.
      if (esRenovacion && renovacionDeId) {
        const hoy = hoyISO();
        const { data: origAnterior } = await supabase
          .from('polizas').select('fecha_fin').eq('id', renovacionDeId).single();
        if (origAnterior && origAnterior.fecha_fin <= hoy) {
          await supabase.from('polizas').update({ estatus: 'VENCIDA' }).eq('id', renovacionDeId);
        }
      }
      await registrarEnCorte(final);
      return final;
    }
  } else {
    // Insertar nueva póliza
    const numProv = numeroManual
      ? numeroManual.trim().toUpperCase()
      : `COF-${Date.now()}`;
    const { data: nueva, error: e1 } = await supabase
      .from('polizas')
      .insert({
        numero_poliza: numProv,
        ...camposBase,
        creado_por: creadoPor || null,
      })
      .select('id')
      .single();
    if (e1) throw e1;
    newId = nueva.id;
    esInsercionNueva = true;
  }

  // A partir de aquí, si algo falla y la póliza se acaba de insertar en esta
  // misma llamada (esInsercionNueva), el registro con folio provisional
  // "COF-<timestamp>" quedaría huérfano y visible. Por eso se envuelve en
  // try/catch: ante cualquier error se marca ELIMINADA (nunca se borra —
  // ver marcarPolizaEliminada) antes de propagar el error.
  try {
    // Si se proporcionó número manual: usarlo directamente, sin generar constancia
    if (numeroManual) {
      const constanciaManual = numeroManual.trim().toUpperCase();
      const { data: final, error: e2 } = await supabase
        .from('polizas')
        .update({ constancia: constanciaManual, numero_poliza: constanciaManual })
        .eq('id', newId)
        .select(SELECT_FULL)
        .single();
      if (e2) throw e2;
      await generarCuotasPoliza(newId, formaPago, primaTotal, fechaInicio, esGestor ?? false, pagos);
      await registrarEnCorte(final);
      return final;
    }

    // Folio global (seq de 8 dígitos): viene de una secuencia real de Postgres
    // (polizas_folio_seq / RPC siguiente_folio_poliza), no de contar filas
    // vivas — así nunca se repite un número aunque después se borren pólizas
    // (contar filas se desincroniza con cada borrado; una secuencia no).
    const { data: globalSeq, error: eSeq } = await supabase.rpc('siguiente_folio_poliza');
    if (eSeq) throw eSeq;

    // Toda emisión nueva es siempre la primera versión (-01) de ese número de póliza.
    // El incremento del sufijo solo ocurre al renovar (ver renovarPoliza).
    const constancia = generarConstancia(ahora, globalSeq ?? 1, 1, oficinaId);

    const { data: final, error: e2 } = await supabase
      .from('polizas')
      .update({ constancia, numero_poliza: constancia })
      .eq('id', newId)
      .select(SELECT_FULL)
      .single();
    if (e2) throw e2;

    await generarCuotasPoliza(newId, formaPago, primaTotal, fechaInicio, esGestor ?? false, pagos);
    await registrarEnCorte(final);

    return final;
  } catch (err) {
    if (esInsercionNueva) {
      // Si el propio rollback falla (p.ej. sin conexión), no debe tapar el
      // error original — igual se propaga para que la operadora lo vea.
      try {
        await marcarPolizaEliminada(newId, { eliminadoPor: creadoPor });
      } catch {
      /* no bloquea el flujo principal */
    }
    }
    throw err;
  }
}

// ── Renovar póliza (incrementa el sufijo de la constancia) ───────────────
// Ejemplo: 01261100000159-01 → 01261100000159-02 (o -03 si la -02 se canceló;
// ver calcularSiguienteRenovacion)
export async function renovarPoliza(polizaId, creadoPor) {
  // 1. Obtener póliza original
  const { data: original, error: e0 } = await supabase
    .from('polizas')
    .select('*')
    .eq('id', polizaId)
    .single();
  if (e0) throw e0;

  // 2-3. Número de la renovación: el siguiente al MÁS ALTO que exista para
  // esta póliza (nunca se reutiliza un número, ni de una cancelada). Lanza
  // error si ya hay una renovación activa o en curso.
  const { constancia: nuevaConstancia } = await calcularSiguienteRenovacion(original);

  // 4. Calcular nuevas fechas (inicio = día siguiente al vencimiento original)
  const fechaInicioNueva = (() => {
    const d = new Date((original.fecha_fin ?? hoyISO()) + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  })();
  const fechaFinNueva = (() => {
    const d = new Date(fechaInicioNueva + 'T12:00:00');
    d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().split('T')[0];
  })();

  // 5. Insertar nueva póliza copiando los datos del original
  const notasOrig = (() => {
    try { return JSON.parse(original.notas ?? '{}'); } catch { return {}; }
  })();
  const datosRenovacion = {
    constancia:         nuevaConstancia,
    numero_poliza:      nuevaConstancia,
    cliente_id:         original.cliente_id,
    vendedor_id:        original.vendedor_id,
    vehiculo_amis_id:   original.vehiculo_amis_id,
    concesionario_id:   original.concesionario_id ?? null,
    anio:               original.anio,
    placas:             original.placas,
    num_serie:          original.num_serie,
    num_motor:          original.num_motor,
    capacidad:          original.capacidad,
    uso:                original.uso,
    tipo_servicio:      original.tipo_servicio,
    aseguradora:        original.aseguradora,
    tipo_poliza:        original.tipo_poliza,
    cobertura_id:       original.cobertura_id,
    forma_pago:         original.forma_pago,
    fecha_inicio:       fechaInicioNueva,
    fecha_fin:          fechaFinNueva,
    hora_inicio:        '12:00:00 hrs.',
    hora_fin:           '12:00:00 hrs.',
    en_letras:          original.en_letras,
    cp_asegurado:       original.cp_asegurado,
    uso_tarifario:      original.uso_tarifario,
    conductor_habitual: original.conductor_habitual,
    conductor_sexo:     original.conductor_sexo,
    conductor_edad:     original.conductor_edad,
    descuento:          0,
    recargo:            0,
    estatus:            'RENOVACION',
    canal_origen:       'RENOVACION',
    oficina_id:         original.oficina_id,
    creado_por:         creadoPor || null,
    notas:              JSON.stringify({ ...notasOrig, renovacionDeId: polizaId }),
  };

  // Siempre un registro NUEVO — nunca se sobrescribe una póliza existente
  // (antes se reutilizaba la -02 cancelada y se perdía su historial).
  const { data: nueva, error: e1 } = await supabase
    .from('polizas').insert(datosRenovacion).select('id').single();
  if (e1) {
    if (e1.code === '23505') {
      throw new Error(`El número ${nuevaConstancia} acaba de ocuparse. Vuelve a intentar la renovación.`);
    }
    throw e1;
  }

  return { id: nueva.id, constancia: nuevaConstancia };
}

// Estatus de una renovación que ya "no cuenta" (no impide volver a renovar).
const ESTATUS_SIN_VIGOR = ['CANCELADA', 'ANULADA', 'ELIMINADA'];

// ── Siguiente número de renovación ────────────────────────────────────────
// Regla: la renovación toma el sufijo SIGUIENTE AL MÁS ALTO que exista para
// esa base, contando canceladas, anuladas y eliminadas — así la cancelada
// queda como registro. Ej.: -01 vencida, -02 cancelada → la nueva es -03.
// Bloquea si ya existe una renovación posterior que sigue en vigor (ya se
// renovó) o una a medias (RENOVACION) — hay que terminarla o eliminarla.
// `poliza` puede ser el id o el objeto con { id, constancia, numero_poliza }.
// Se usa también en la pantalla para mostrar el número antes de confirmar.
export async function calcularSiguienteRenovacion(poliza) {
  let original = poliza;
  if (typeof poliza !== 'object') {
    const { data, error } = await supabase
      .from('polizas').select('id, constancia, numero_poliza').eq('id', poliza).single();
    if (error) throw error;
    original = data;
  }
  const constanciaOrig = original.constancia ?? original.numero_poliza ?? '';
  const match = constanciaOrig.match(/^(.+)-(\d+)$/);
  if (!match) throw new Error('Formato de constancia inválido para renovación');
  const base = match[1];
  const sufijoOrig = parseInt(match[2], 10);

  const { data: hermanas, error } = await supabase
    .from('polizas')
    .select('id, constancia, estatus')
    .like('constancia', `${base}-%`);
  if (error) throw error;

  const versiones = (hermanas ?? [])
    .map((h) => {
      const m = (h.constancia ?? '').match(/^(.+)-(\d+)$/);
      return m && m[1] === base ? { ...h, sufijo: parseInt(m[2], 10) } : null;
    })
    .filter(Boolean);

  const posteriores = versiones.filter((v) => v.sufijo > sufijoOrig);
  const aMedias = posteriores.find((v) => v.estatus === 'RENOVACION');
  if (aMedias) {
    throw new Error(
      `Ya hay una renovación a medias de esta póliza (${aMedias.constancia}). Termínala desde "Subsecuentes y renovaciones" o pide a administración que la elimine.`,
    );
  }
  const enVigor = posteriores.find((v) => !ESTATUS_SIN_VIGOR.includes(v.estatus));
  if (enVigor) {
    throw new Error(`Esta póliza ya fue renovada como ${enVigor.constancia}.`);
  }

  const maxSufijo = Math.max(sufijoOrig, ...versiones.map((v) => v.sufijo));
  const constancia = `${base}-${String(maxSufijo + 1).padStart(2, '0')}`;
  // Renovaciones previas que no prosperaron (se saltan sus números).
  const saltadas = posteriores
    .sort((a, b) => a.sufijo - b.sufijo)
    .map((v) => ({ constancia: v.constancia, estatus: v.estatus }));
  return { constancia, saltadas };
}

// ── Cargar póliza completa por ID (para generar PDF) ──────────────────────
export async function fetchPolizaById(id) {
  const { data, error } = await supabase
    .from('polizas')
    .select(`
      *,
      clientes(id, nombre, apellido, rfc, curp, telefono, direccion, calle, numero_ext, numero_int, colonia, ciudad, estado, cp),
      vendedores(id, nombre, apellido, codigo),
      concesionarios(id, nombre, apellido1, apellido2),
      oficinas(id, nombre),
      usuarios!polizas_creado_por_fkey(id_muestra),
      vehiculos_amis(id, cve, mr, marca, tipo, dc, dl, anio),
      coberturas(nombre, prima_neta, recargo, prima_total, cobertura_rubros(id, rubro, prima_neta, monto_maximo, es_sublimite, orden))
    `)
    .eq('id', id)
    .single();
  if (error) throw error;
  return { ...data, estatus: calcularEstatus(data.estatus, data.fecha_fin) };
}

// ── Cancelar póliza ───────────────────────────────────────────────────────
export async function cancelarPoliza(id, motivo, canceladoPor, tipoEndoso) {
  const { error: e1 } = await supabase
    .from('polizas')
    .update({ estatus: 'CANCELADA', notas: motivo || null })
    .eq('id', id);
  if (e1) throw e1;

  await supabase.from('polizas_historial').insert({
    poliza_id:    id,
    estatus_nuevo: 'CANCELADA',
    tipo_endoso:   tipoEndoso || null,
    notas:         motivo || null,
    cambiado_por:  canceladoPor || null,
  });
}

// ── Editar póliza (datos vehículo) ────────────────────────────────────────
export async function editarPoliza(id, { numSerie, numMotor, placas }, editadoPor, motivo) {
  const updates = {
    actualizado_por: editadoPor || null,
    actualizado_at:  new Date().toISOString(),
  };
  if (numSerie !== undefined) updates.num_serie = numSerie?.toUpperCase() || null;
  if (numMotor !== undefined) updates.num_motor = numMotor?.toUpperCase() || null;
  if (placas   !== undefined) updates.placas   = placas?.toUpperCase()   || null;

  const { error } = await supabase.from('polizas').update(updates).eq('id', id);
  if (error) throw error;

  await supabase.from('polizas_historial').insert({
    poliza_id:    id,
    estatus_nuevo: 'EDITADA',
    notas:         motivo || null,
    cambiado_por:  editadoPor || null,
  });
}

// ── Cambiar oficina y/o operador asignado a una póliza ────────────────────
// `updates` puede traer oficina_id y/o creado_por — solo se actualiza lo que
// realmente cambió (ver ModalCambiarOficina en AdminPolizas.jsx).
export async function cambiarOficinaPoliza(id, updates, notas) {
  const { error } = await supabase.from('polizas').update(updates).eq('id', id);
  if (error) throw error;

  await supabase.from('polizas_historial').insert({
    poliza_id:    id,
    estatus_nuevo: null,
    notas:         notas || null,
    cambiado_por:  null,
  });
}

// ── Contar pólizas activas de un cliente ──────────────────────────────────
export async function contarPolizasCliente(clienteId) {
  if (!clienteId) return 0;
  const { count, error } = await supabase
    .from('polizas')
    .select('id', { count: 'exact', head: true })
    .eq('cliente_id', clienteId)
    .in('estatus', ['VIGENTE','POR VENCER','VENCIDA','CANCELADA','ANULADA']);
  if (error) throw error;
  return count ?? 0;
}

// ── Contar pólizas activas de un concesionario ────────────────────────────
export async function contarPolizasConcesionario(concesionarioId) {
  if (!concesionarioId) return 0;
  const { count, error } = await supabase
    .from('polizas')
    .select('id', { count: 'exact', head: true })
    .eq('concesionario_id', concesionarioId)
    .in('estatus', ['VIGENTE','POR VENCER','VENCIDA','CANCELADA','ANULADA']);
  if (error) throw error;
  return count ?? 0;
}

// ── Cargar pólizas de la lista ─────────────────────────────────────────────
export async function fetchPolizas(oficinaId = null, creadoPorId = null) {
  const construir = () => {
    let q = supabase
      .from('polizas')
      .select(`
        id, numero_poliza, constancia, estatus, forma_pago,
        fecha_inicio, fecha_fin, created_at,
        clientes(nombre, apellido),
        vendedores(nombre, apellido),
        coberturas(nombre, prima_neta, recargo, prima_total, cobertura_rubros(id, rubro, prima_neta, monto_maximo, es_sublimite, orden))
      `)
      .in('estatus', ['VIGENTE','POR VENCER','VENCIDA','CANCELADA','ANULADA'])
      .order('fecha_inicio', { ascending: false });
    if (oficinaId) q = q.eq('oficina_id', oficinaId);
    if (creadoPorId) q = q.eq('creado_por', creadoPorId);
    return q;
  };
  const { data, error } = await traerTodoConError(construir);
  if (error) throw error;
  return (data ?? []).map(p => ({ ...p, estatus: calcularEstatus(p.estatus, p.fecha_fin) }));
}

// ── Mapear póliza DB → objeto PolizaPDF ───────────────────────────────────
export function buildPolizaPDF(poliza, oficina, config = {}) {
  const derechos  = config.derechos_emision ?? 400;
  const ivaPct    = config.iva_pct          ?? 16;
  const { primaNeta, recargo, iva, total } =
    desglosePrimaCobertura(poliza.coberturas, derechos, ivaPct);
  const cliente       = poliza.clientes       ?? {};
  const vendedor      = poliza.vendedores     ?? {};
  const concesionario = poliza.concesionarios ?? null;
  const oficinaPDF    = poliza.oficinas ?? oficina ?? null;
  const creadorMuestra = poliza.usuarios?.id_muestra ?? null;
  const nombreBase   = [cliente.nombre, cliente.apellido].filter(Boolean).join(' ').toUpperCase();
  const nombreConc   = concesionario
    ? [concesionario.nombre, concesionario.apellido1, concesionario.apellido2]
        .filter(Boolean).join(' ').toUpperCase()
    : null;
  const nombre = nombreConc ? `${nombreBase} Y/O ${nombreConc}` : nombreBase;

  return {
    empresa:      EMPRESA,
    numeroPoliza: poliza.constancia || poliza.numero_poliza,
    tipoPlan:     poliza.tipo_poliza || 'TAXI BÁSICA 2500',
    emision:      fmtFecha(poliza.created_at?.split('T')[0]),
    emisionHora:  poliza.emision_hora || '',
    estatus:      calcularEstatus(poliza.estatus, poliza.fecha_fin),
    codigoQR:     poliza.constancia
      ? `${window.location.origin}/aura/verificar/${poliza.constancia}`
      : '',

    contratante: {
      nombre,
      rfc:              cliente.rfc || '',
      curp:             cliente.curp || '',
      telefono:         cliente.telefono || '',
      conductorHabitual:poliza.conductor_habitual || '',
      conductorSexo:    poliza.conductor_sexo    || '',
      conductorEdad:    poliza.conductor_edad    || '',
      constancia:       poliza.constancia || '—',
      usoTarifario:     poliza.uso_tarifario || '15',
      direccion: {
        calle: cliente.direccion
          || [
               cliente.calle,
               cliente.numero_ext,
               cliente.numero_int ? `Int. ${cliente.numero_int}` : null,
             ].filter(Boolean).join(' ')
          || '',
        colonia:   cliente.colonia || '',
        municipio: cliente.ciudad  || '',
        estado:    cliente.estado  || '',
        cp:        cliente.cp      || '',
      },
    },

    vehiculo: {
      marca:       (poliza.vehiculos_amis?.marca) || '',
      modelo:      (poliza.vehiculos_amis?.tipo)  || '',
      version:     (poliza.vehiculos_amis?.dc)    || '',
      descripcion: (poliza.vehiculos_amis?.dl)    || poliza.notas || '',
      anio:        poliza.anio?.toString()         || '',
      placas:    poliza.placas                           || '',
      serie:     poliza.num_serie                        || '',
      motor:     poliza.num_motor                        || '',
      capacidad: poliza.capacidad                        || '4 OCUPANTES',
      uso:       poliza.uso                              || 'SERVICIO PUBLICO',
      tipo:      poliza.tipo_servicio                    || 'TAXI',
      codAMIS:   String(poliza.vehiculos_amis?.cve ?? '') || '',
      clase:     'Sedán',
    },

    vigencia: {
      inicio:     fmtFecha(poliza.fecha_inicio),
      inicioHora: poliza.hora_inicio || '12:00:00 hrs.',
      fin:        fmtFecha(poliza.fecha_fin),
      finHora:    poliza.hora_fin    || '12:00:00 hrs.',
    },

    prima: {
      neta:      primaNeta,
      descuento: poliza.descuento || 0,
      premioNeto:primaNeta,
      recargo,
      derechos,
      iva,
      total,
      enLetras:  poliza.en_letras    || '',
      formaPago: poliza.forma_pago   || 'CONTADO',
    },

    coberturas: rubrosACoberturasPDF(poliza.coberturas?.cobertura_rubros),

    agencia: {
      id:       oficinaPDF?.id     ?? null,
      nombre:   oficinaPDF?.nombre ?? '',
      operador: creadorMuestra != null ? `${creadorMuestra}` : '',
      vendedor: vendedor.id === 1 ? '1' : (vendedor.codigo || '—'),
    },

    condiciones: mockCondiciones,
  };
}
