// ============================================================
// src/services/oficinasCorte.js
// Corte compartido entre oficinas (oficinas.corte_oficina_id, ver
// archivos_apoyo/migracion_corte_compartido_oficinas.sql): una oficina
// puede hacer el corte de otra (AV. E. ZAPATA hace el de GALERÍAS). Las
// pólizas conservan su oficina_id; aquí se resuelve qué oficinas entran en
// el corte/pólizas/pagos/comisiones de quién. La oficina cuyo corte lo hace
// otra queda en solo lectura en AMPARO.
// ============================================================
import { supabase } from "../supabaseClient";

let cache = null; // Promise<[{ id, nombre, corte_oficina_id }]>

export function fetchOficinas() {
  if (!cache) {
    cache = supabase
      .from("oficinas")
      .select("id, nombre, corte_oficina_id")
      .order("nombre")
      .then(({ data, error }) => {
        if (error) {
          cache = null;
          throw error;
        }
        return data ?? [];
      });
  }
  return cache;
}

// Oficina que hace el corte de `oficinaId` (ella misma si hace el suyo).
export function oficinaDeCorte(oficinas, oficinaId) {
  const o = oficinas.find((x) => x.id === oficinaId);
  return o?.corte_oficina_id ?? oficinaId;
}

// Oficinas cuyos datos ve/trabaja la oficina `oficinaId`: ella misma y las
// que le delegan su corte. Una oficina en solo lectura solo se ve a sí misma.
export async function oficinasDelCorte(oficinaId) {
  if (oficinaId == null) return [];
  const oficinas = await fetchOficinas();
  return oficinas.filter(
    (o) => o.id === oficinaId || o.corte_oficina_id === oficinaId,
  );
}

export async function idsOficinasDelCorte(oficinaId) {
  return (await oficinasDelCorte(oficinaId)).map((o) => o.id);
}

// El usuario es de una oficina cuyo corte lo hace otra: solo lectura.
export function esSoloLecturaAmparo(usuario) {
  return usuario?.oficinas?.corte_oficina_id != null;
}

// Filtro por oficina(s) de una consulta PostgREST. `campo` puede ser
// anidado ("polizas_amparo.oficina_id"). Sin oficina (admin) no filtra.
export function filtrarOficinas(query, campo, ids) {
  if (!ids || ids.length === 0) return query;
  return ids.length === 1 ? query.eq(campo, ids[0]) : query.in(campo, ids);
}
