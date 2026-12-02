// ============================================================
// src/services/renovaciones.js
// Lógica compartida de renovaciones (panel del analista y seguimiento de
// la operadora):
//   · Detectar si una póliza ya se renovó (por constancia o por No. de serie).
//   · Bitácora de contactos con el cliente (tabla renovaciones_seguimiento).
//   · Enlaces de WhatsApp / llamada.
// ============================================================
import { supabase } from "../supabaseClient";

// Una renovación posterior ya no cuenta si se canceló, anuló o eliminó.
export const SIN_VIGOR = ["CANCELADA", "ANULADA", "ELIMINADA"];

// La constancia sigue el formato BASE-NN; renovar incrementa el sufijo
// (ver renovarPoliza en services/polizas.js). Se revisan varias posteriores,
// no solo la +1: si una renovación se cancela, la siguiente toma el número
// que sigue (-01 → -02 cancelada → -03).
const MAX_SALTOS_RENOVACION = 6;
export function posterioresConstancia(constancia) {
  const m = (constancia || "").match(/^(.+)-(\d+)$/);
  if (!m) return [];
  const n = parseInt(m[2], 10);
  return Array.from(
    { length: MAX_SALTOS_RENOVACION },
    (_, i) => `${m[1]}-${String(n + 1 + i).padStart(2, "0")}`,
  );
}

// No. de serie usable para reconocer el mismo vehículo: se descartan vacíos
// y valores de relleno ("TRAMITE", "S/N", …) que no identifican a nadie.
export function serieValida(serie) {
  const s = String(serie ?? "").trim().toUpperCase().replace(/\s+/g, "");
  if (s.length < 8 || !/\d/.test(s)) return null;
  return s;
}

function enBloques(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// Recibe pólizas con { id, constancia|numero_poliza, num_serie, fecha_inicio }
// y regresa un Set con los ids que YA tienen una renovación vigente:
//   · por constancia: existe -02, -03… que no está cancelada/anulada/eliminada;
//   · por No. de serie: el mismo vehículo tiene una póliza posterior vigente
//     (renovaciones capturadas con otra constancia, p. ej. -05 → base nueva -01).
export async function idsRenovadas(polizas) {
  if (!polizas?.length) return new Set();

  const conPosteriores = polizas.map((p) => ({
    p,
    posteriores: posterioresConstancia(p.constancia || p.numero_poliza),
  }));
  const constancias = [...new Set(conPosteriores.flatMap((x) => x.posteriores))];
  const series = [
    ...new Set(
      polizas
        .filter((p) => serieValida(p.num_serie))
        .map((p) => String(p.num_serie).trim()),
    ),
  ];

  const consultas = [
    ...enBloques(constancias, 150).map((b) =>
      supabase.from("polizas").select("id, constancia, estatus").in("constancia", b),
    ),
    ...enBloques(series, 100).map((b) =>
      supabase.from("polizas").select("id, num_serie, fecha_inicio, estatus").in("num_serie", b),
    ),
  ];
  const resultados = await Promise.all(consultas);
  resultados.forEach((r) => {
    if (r.error) console.error("Error buscando renovaciones:", r.error.message);
  });
  const nConst = Math.ceil(constancias.length / 150);
  const filasConst = resultados.slice(0, nConst).flatMap((r) => r.data ?? []);
  const filasSerie = resultados.slice(nConst).flatMap((r) => r.data ?? []);

  const porConstancia = new Map(filasConst.map((s) => [s.constancia, s]));
  const porSerie = new Map();
  filasSerie.forEach((s) => {
    const k = serieValida(s.num_serie);
    if (!k) return;
    const arr = porSerie.get(k) ?? [];
    arr.push(s);
    porSerie.set(k, arr);
  });

  const renovadas = new Set();
  conPosteriores.forEach(({ p, posteriores }) => {
    const porConst = posteriores.some((c) => {
      const s = porConstancia.get(c);
      return !!s && !SIN_VIGOR.includes(s.estatus);
    });
    const k = serieValida(p.num_serie);
    const porVin =
      !!k &&
      !!p.fecha_inicio &&
      (porSerie.get(k) ?? []).some(
        (s) =>
          s.id !== p.id &&
          !SIN_VIGOR.includes(s.estatus) &&
          s.estatus !== "GUARDADO" &&
          !!s.fecha_inicio &&
          s.fecha_inicio > p.fecha_inicio,
      );
    if (porConst || porVin) renovadas.add(p.id);
  });
  return renovadas;
}

// ── Bitácora de contactos ──────────────────────────────────────────────────

export const RESULTADOS_CONTACTO = [
  { k: "NO_CONTESTO",       label: "No contestó",              tono: "gris"  },
  { k: "LO_VA_A_PENSAR",    label: "Lo va a pensar",           tono: "ambar" },
  { k: "PROMETIO_VENIR",    label: "Prometió venir",           tono: "azul"  },
  { k: "YA_RENOVO",         label: "Dice que ya renovó",       tono: "verde" },
  { k: "OTRA_ASEGURADORA",  label: "Se fue con otra aseguradora", tono: "rojo", cierra: true },
  { k: "VENDIO_VEHICULO",   label: "Vendió / dio de baja el vehículo", tono: "rojo", cierra: true },
  { k: "NO_LE_INTERESA",    label: "No le interesa",           tono: "rojo",  cierra: true },
  { k: "NUMERO_EQUIVOCADO", label: "Número equivocado",        tono: "gris"  },
  { k: "OTRO",              label: "Otro",                     tono: "gris"  },
];
export const RESULTADO_POR_CLAVE = Object.fromEntries(
  RESULTADOS_CONTACTO.map((r) => [r.k, r]),
);
export const TONO_CLS = {
  gris:  "bg-gray-100 text-gray-600",
  ambar: "bg-amber-50 text-amber-700",
  azul:  "bg-blue-50 text-blue-700",
  verde: "bg-emerald-50 text-emerald-700",
  rojo:  "bg-red-50 text-red-700",
};

// Último contacto registrado por póliza → Map(poliza_id → fila).
export async function fetchUltimosContactos(polizaIds) {
  const mapa = new Map();
  if (!polizaIds?.length) return mapa;
  const res = await Promise.all(
    enBloques(polizaIds, 150).map((b) =>
      supabase
        .from("renovaciones_seguimiento")
        .select("id, poliza_id, resultado, nota, fecha_promesa, created_at")
        .in("poliza_id", b)
        .order("created_at", { ascending: false }),
    ),
  );
  res.forEach((r) => {
    if (r.error) {
      console.error("Error cargando seguimiento:", r.error.message);
      return;
    }
    (r.data ?? []).forEach((c) => {
      if (!mapa.has(c.poliza_id)) mapa.set(c.poliza_id, c);
    });
  });
  return mapa;
}

export async function registrarContacto({ polizaId, resultado, nota, fechaPromesa, oficinaId, usuarioId }) {
  const { data, error } = await supabase
    .from("renovaciones_seguimiento")
    .insert({
      poliza_id: polizaId,
      resultado,
      nota: nota?.trim() || null,
      fecha_promesa: resultado === "PROMETIO_VENIR" ? fechaPromesa || null : null,
      oficina_id: oficinaId ?? null,
      creado_por: usuarioId,
    })
    .select("id, poliza_id, resultado, nota, fecha_promesa, created_at")
    .single();
  if (error) throw error;
  return data;
}

// ── WhatsApp / llamada ──────────────────────────────────────────────────────

// Teléfono a formato internacional de México (52 + 10 dígitos). null si no
// parece un número válido.
export function telefonoMx(tel) {
  let d = String(tel ?? "").replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("521")) d = "52" + d.slice(3);
  if (d.length === 10) return "52" + d;
  if (d.length === 12 && d.startsWith("52")) return d;
  return null;
}

export function fmtFechaLarga(str) {
  if (!str) return "";
  return new Date(str + "T12:00:00").toLocaleDateString("es-MX", {
    day: "numeric", month: "long", year: "numeric",
  });
}

export function fmtFechaCorta(iso) {
  if (!iso) return "";
  const d = iso.length > 10 ? new Date(iso) : new Date(iso + "T12:00:00");
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
}

export function textoUltimoContacto(contacto) {
  if (!contacto) return "Sin contactar";
  const r = RESULTADO_POR_CLAVE[contacto.resultado];
  return [
    r?.label ?? contacto.resultado,
    fmtFechaCorta(contacto.created_at),
    contacto.fecha_promesa ? `viene el ${fmtFechaCorta(contacto.fecha_promesa)}` : "",
    contacto.nota ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function linkWhatsApp(tel, mensaje) {
  const n = telefonoMx(tel);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(mensaje)}`;
}

export function linkLlamada(tel) {
  const d = String(tel ?? "").replace(/\D/g, "");
  return d.length >= 10 ? `tel:${d}` : null;
}

// Descripción corta del vehículo: catálogo AMIS o, en pólizas importadas del
// sistema anterior, el texto guardado en notas.
export function vehiculoTexto(p) {
  const v = p.vehiculos_amis;
  if (v?.marca || v?.tipo) return [v.marca, v.tipo, p.anio].filter(Boolean).join(" ");
  const notas = String(p.notas ?? "").trim();
  if (notas && !notas.startsWith("{")) return [notas, p.anio].filter(Boolean).join(" ");
  return p.anio ? String(p.anio) : "";
}

export function mensajeRenovacion(p) {
  const nombre = String(p.clientes?.nombre ?? "").trim().split(/\s+/)[0] || "";
  const saludo = nombre ? `Hola ${nombre.charAt(0)}${nombre.slice(1).toLowerCase()}` : "Hola";
  const vehiculo = vehiculoTexto(p);
  const poliza = p.constancia || p.numero_poliza || "";
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const vencida = p.fecha_fin && new Date(p.fecha_fin + "T00:00:00") < hoy;
  const cuando = vencida
    ? `venció el ${fmtFechaLarga(p.fecha_fin)}`
    : `vence el ${fmtFechaLarga(p.fecha_fin)}`;
  return (
    `${saludo}, le saludamos de Amparo. ` +
    `Le recordamos que su póliza ${poliza}${vehiculo ? ` del ${vehiculo}` : ""} ${cuando}. ` +
    `¿Le ayudamos a renovarla para que siga protegido? Puede pasar a nuestra oficina o responder este mensaje.`
  );
}
