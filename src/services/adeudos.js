// ============================================================
// src/services/adeudos.js
// Bloqueo por adeudo: un asegurado o un vehículo (No. de serie) con cuotas
// vencidas sin pagar en pólizas anteriores no puede emitir / renovar hasta
// que Administración libere esa emisión. La regla vive en la BD
// (adeudos_previos + trigger trg_bloquear_por_adeudo); aquí solo se consulta
// para avisar a tiempo en el cotizador.
// ============================================================
import { supabase } from "../supabaseClient";

export async function fetchAdeudosPrevios({ serie, clienteId, excluirPolizaId = null }) {
  if (!serie && !clienteId) return [];
  const { data, error } = await supabase.rpc("adeudos_previos", {
    p_num_serie: serie || null,
    p_cliente_id: clienteId ?? null,
    p_excluir_poliza_id: excluirPolizaId ?? null,
  });
  if (error) throw error;
  return data ?? [];
}

// Solicitud pendiente (SOLICITADA) o liberación lista para usarse (LIBERADA).
export async function fetchLiberacionActual({ serie, clienteId }) {
  if (!serie && !clienteId) return null;
  const { data, error } = await supabase.rpc("liberacion_adeudo_actual", {
    p_num_serie: serie || null,
    p_cliente_id: clienteId ?? null,
  });
  if (error) throw error;
  return (Array.isArray(data) ? data[0] : data) ?? null;
}

export async function solicitarLiberacionAdeudo({ serie, clienteId, motivo }) {
  const { data, error } = await supabase.rpc("solicitar_liberacion_adeudo", {
    p_num_serie: serie || null,
    p_cliente_id: clienteId ?? null,
    p_motivo: motivo || null,
  });
  if (error) throw error;
  return data;
}

export async function resolverLiberacionAdeudo({ id, aprobar, nota }) {
  const { data, error } = await supabase.rpc("resolver_liberacion_adeudo", {
    p_id: id,
    p_aprobar: aprobar,
    p_nota: nota || null,
  });
  if (error) throw error;
  return data;
}

export async function fetchLiberacionesAdeudoPendientes() {
  const { data, error } = await supabase
    .from("liberaciones_adeudo")
    .select("id, cliente_id, num_serie, polizas_adeudo, monto_adeudo, motivo, solicitado_at, clientes(nombre, apellido), oficinas(nombre)")
    .eq("estatus", "SOLICITADA")
    .order("solicitado_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export const fmtMoneda = (n) =>
  "$" +
  new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
    Number(n ?? 0),
  );

export const totalAdeudo = (adeudos) =>
  (adeudos ?? []).reduce((s, a) => s + Number(a.monto_adeudo ?? 0), 0);

// El error del trigger en la BD empieza con "ADEUDO_PREVIO:".
export const esErrorAdeudo = (e) => String(e?.message ?? "").includes("ADEUDO_PREVIO");
export const mensajeErrorAdeudo = (e) =>
  String(e?.message ?? "").replace(/^.*ADEUDO_PREVIO:\s*/, "");
