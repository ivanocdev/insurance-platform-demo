/**
 * Demo data for Amparo.
 *
 * A fictional auto-insurance agency with three offices. It sells its own
 * policies (Aura) and policies from other insurers, collects payments in
 * installments, pays commissions and handles claims with field adjusters.
 *
 * Every person, plate, VIN and amount here is made up. Dates are generated
 * relative to today so expirations, overdue payments and dashboards always
 * look current.
 */
import vehiculos from "./vehiculos.json";

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(13193);
const pick = (list) => list[Math.floor(rand() * list.length)];
const between = (min, max) => Math.floor(min + rand() * (max - min + 1));

// Correos sin acentos ni espacios (Héctor → hector).
const paraCorreo = (texto) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, "");

const DAY = 86400000;
const today = new Date();
today.setHours(12, 0, 0, 0);
const dateOffset = (days) => new Date(today.getTime() + days * DAY);
const isoDate = (days) => dateOffset(days).toISOString().slice(0, 10);
const isoDateTime = (days, hour = 10) => {
  const d = dateOffset(days);
  d.setHours(hour, between(0, 59), 0, 0);
  return d.toISOString();
};
const addMonths = (iso, months) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
};

export const DEMO_PASSWORD = "demo1234";

// ── Catálogos ────────────────────────────────────────────────────────────────

const roles = [
  "ADMINISTRACION",
  "OPERADOR",
  "ANALISTA",
  "CABINERO_SINIESTROS",
  "AJUSTADOR",
  "SUPERVISOR_SINIESTROS",
  "VENTAS",
].map((nombre, i) => ({ id: i + 1, nombre }));
const rolId = (nombre) => roles.find((r) => r.nombre === nombre).id;

const oficinas = [
  { id: 1, nombre: "OFICINA CENTRO", color: "#2563eb", corte_oficina_id: 1 },
  { id: 2, nombre: "OFICINA NORTE", color: "#16a34a", corte_oficina_id: 2 },
  { id: 3, nombre: "OFICINA SUR", color: "#f59e0b", corte_oficina_id: 3 },
];

const aseguradoras = ["AURA", "ATLAS", "AXA", "HDI", "QUALITAS", "ANA", "AFIRME", "BANORTE", "SURA"].map(
  (nombre, i) => ({ id: i + 1, nombre }),
);

// ── Usuarios (cada cuenta demo es un rol distinto) ─────────────────────────────

const staff = [
  ["admin", "Daniela", "Ruiz", "ADMINISTRACION", null, false],
  ["operador", "Jorge", "Salinas", "OPERADOR", 1, true],
  ["operador.norte", "Andrea", "Campos", "OPERADOR", 2, true],
  ["analista", "Paola", "Méndez", "ANALISTA", null, false],
  ["cabina", "Ricardo", "Núñez", "CABINERO_SINIESTROS", null, false],
  ["ajustador", "Mario", "Herrera", "AJUSTADOR", null, false],
  ["ajustador2", "Luis", "Paredes", "AJUSTADOR", null, false],
  ["supervisor", "Elena", "Vargas", "SUPERVISOR_SINIESTROS", null, false],
  ["ventas", "Laura", "Ríos", "VENTAS", null, false],
];

const auth_users = [];
const usuarios = staff.map(([user, nombre, apellido, rol, oficina, encargado], i) => {
  const id = `00000000-0000-4000-c000-${String(i + 1).padStart(12, "0")}`;
  const email = `${user}@amparo.demo`;
  auth_users.push({ id, email, password: DEMO_PASSWORD, user_metadata: { nombre } });
  return {
    id,
    id_muestra: 1000 + i + 1,
    nombre,
    apellido,
    email,
    telefono: `777 ${between(100, 999)} ${between(1000, 9999)}`,
    rol_id: rolId(rol),
    oficina_id: oficina,
    encargado_oficina: encargado,
    activo: true,
    created_at: isoDateTime(-between(200, 500)),
  };
});
const userBy = (prefix) => usuarios.find((u) => u.email.startsWith(`${prefix}@`));

export const DEMO_ACCOUNTS = [
  { email: "admin@amparo.demo", role: "Administración" },
  { email: "operador@amparo.demo", role: "Operador" },
  { email: "analista@amparo.demo", role: "Analista" },
  { email: "cabina@amparo.demo", role: "Cabina" },
  { email: "ajustador@amparo.demo", role: "Ajustador" },
  { email: "supervisor@amparo.demo", role: "Supervisor" },
  { email: "ventas@amparo.demo", role: "Ventas" },
];

const vendedores = [
  ["Marco", "Cruz", 1], ["Carlos", "Soto", 1], ["Patricia", "Morales", 2],
  ["Rubén", "Ibarra", 2], ["Sandra", "León", 3], ["Héctor", "Flores", 3],
].map(([nombre, apellido, oficina], i) => ({
  id: i + 1,
  nombre,
  apellido,
  codigo: `V${String(i + 1).padStart(3, "0")}`,
  email: `${paraCorreo(nombre)}.${paraCorreo(apellido)}@amparo.demo`,
  telefono: `777 ${between(100, 999)} ${between(1000, 9999)}`,
  oficina: oficina,
  activo: true,
  created_at: isoDateTime(-300),
}));

// ── Coberturas ────────────────────────────────────────────────────────────────

const grupos_coberturas = [
  { id: 1, nombre: "Servicio público (taxi)" },
  { id: 2, nombre: "Plataformas (Uber, DiDi)" },
  { id: 3, nombre: "Particular" },
];

const coberturaDefs = [
  [1, "RC Taxi Básica", 2890, 0, "ESTANDAR"],
  [1, "Taxi Amplia", 6450, 350, "PROGRESIVO"],
  [2, "Plataforma Esencial", 3590, 150, "ESTANDAR"],
  [2, "Plataforma Plus", 5290, 290, "COSTOS_DIVIDIDOS"],
  [3, "Particular Limitada", 4190, 200, "ESTANDAR"],
  [3, "Particular Amplia", 7890, 420, "PROGRESIVO"],
];
const coberturas = coberturaDefs.map(([grupo, nombre, neta, recargo, regla], i) => ({
  id: i + 1,
  grupo_id: grupo,
  nombre,
  prima_base: neta,
  prima_neta: neta,
  recargo,
  prima_total: Math.round((neta + recargo + 450) * 1.16),
  regla_pago: regla,
  duracion_meses: 12,
  oficina_id: null,
  activa: true,
}));

const rubros = [
  ["Responsabilidad civil daños a terceros", 1500000, false],
  ["Gastos médicos ocupantes", 200000, false],
  ["Asistencia legal", 0, false],
  ["Asistencia vial y grúa", 0, false],
  ["Daños materiales (deducible 5%)", 0, true],
  ["Robo total (deducible 10%)", 0, true],
];
const cobertura_rubros = [];
coberturas.forEach((c) => {
  const count = c.nombre.includes("Amplia") || c.nombre.includes("Plus") ? 6 : 4;
  rubros.slice(0, count).forEach(([rubro, monto, sub], i) => {
    cobertura_rubros.push({
      id: cobertura_rubros.length + 1,
      cobertura_id: c.id,
      rubro,
      prima_neta: Math.round(c.prima_neta / count),
      monto_maximo: monto,
      es_sublimite: sub,
      orden: i + 1,
    });
  });
});

// ── Clientes y pólizas propias (Aura) ───────────────────────────────────────────

const nombres = ["José", "María", "Juan", "Guadalupe", "Francisco", "Verónica", "Miguel", "Alejandra", "Luis", "Rosa", "Antonio", "Claudia", "Fernando", "Adriana", "Raúl", "Gabriela", "Arturo", "Leticia", "Ricardo", "Silvia", "Eduardo", "Norma", "Javier", "Patricia", "Roberto", "Mónica"];
const apellidos = ["Hernández", "García", "Martínez", "López", "González", "Pérez", "Rodríguez", "Sánchez", "Ramírez", "Cruz", "Flores", "Gómez", "Díaz", "Reyes", "Morales", "Jiménez", "Torres", "Vázquez", "Ruiz", "Mendoza"];
const colonias = [["Centro", "62000"], ["Las Palmas", "62050"], ["Lomas de la Selva", "62270"], ["Jardines", "62440"], ["Lomas", "62550"], ["Del Valle", "62577"]];

const clientes = Array.from({ length: 48 }, (_, i) => {
  const nombre = pick(nombres);
  const apellido = `${pick(apellidos)} ${pick(apellidos)}`;
  const [colonia, cp] = pick(colonias);
  const iniciales = (apellido.slice(0, 2) + apellido.split(" ")[1][0] + nombre[0])
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const nacimiento = `${between(60, 99)}${String(between(1, 12)).padStart(2, "0")}${String(between(1, 28)).padStart(2, "0")}`;
  return {
    id: i + 1,
    nombre,
    apellido,
    rfc: `${iniciales}${nacimiento}${pick(["A1", "B2", "C3", "H4"])}${between(0, 9)}`,
    curp: `${iniciales}${nacimiento}H${pick(["MS", "DF", "MC"])}XXX0${between(0, 9)}`,
    telefono: `777 ${between(100, 999)} ${between(1000, 9999)}`,
    email: i % 3 === 0 ? `${paraCorreo(nombre)}.${i}@correo.demo` : null,
    calle: `Calle ${pick(["Hidalgo", "Morelos", "Juárez", "Allende", "Reforma", "Zaragoza"])}`,
    numero_ext: String(between(1, 400)),
    numero_int: null,
    colonia,
    ciudad: "Cuernavaca",
    estado: "Morelos",
    cp,
    direccion: null,
    activo: true,
    creado_por: userBy("operador").id,
    created_at: i < 4 ? isoDateTime(-between(0, Math.max(0, today.getDate() - 1))) : isoDateTime(-between(10, 400)),
  };
});

const placas = () => `${String.fromCharCode(65 + between(0, 25))}${String.fromCharCode(65 + between(0, 25))}${String.fromCharCode(65 + between(0, 25))}-${between(100, 999)}-${String.fromCharCode(65 + between(0, 25))}`;
const vin = () => Array.from({ length: 17 }, () => "ABCDEFGHJKLMNPRSTUVWXYZ0123456789"[between(0, 32)]).join("");

const PLAN_PAGOS = { CONTADO: 1, "4 PARCIALES": 4, TRIMESTRAL: 4, CUATRIMESTRAL: 3, SEMESTRAL: 2, MENSUAL: 12 };
const MESES_ENTRE_PAGOS = { CONTADO: 12, "4 PARCIALES": 1, TRIMESTRAL: 3, CUATRIMESTRAL: 4, SEMESTRAL: 6, MENSUAL: 1 };

const polizas = [];
const pagos = [];
let folio = 1;

for (let i = 0; i < 70; i++) {
  const cliente = clientes[i % clientes.length];
  const oficina = oficinas[i % 3];
  const cobertura = coberturas[i % coberturas.length];
  const vehiculo = vehiculos[between(0, vehiculos.length - 1)];
  // Spread start dates over the last 13 months so there are expired and expiring policies.
  // A few policies are from today and this month so the dashboards have activity.
  const dayOfMonth = today.getDate();
  const inicioOffset = i < 3 ? 0 : i < 10 ? -between(0, Math.max(0, dayOfMonth - 1)) : -between(5, 395);
  const fecha_inicio = isoDate(inicioOffset);
  const fecha_fin = addMonths(fecha_inicio, 12);
  const forma_pago = pick(["CONTADO", "CONTADO", "4 PARCIALES", "TRIMESTRAL", "SEMESTRAL", "MENSUAL"]);
  const yy = fecha_inicio.slice(2, 4);
  const constancia = `01${yy}${String(oficina.id).padStart(2, "0")}${String(folio).padStart(8, "0")}-01`;
  const operador = oficina.id === 2 ? userBy("operador.norte") : userBy("operador");
  const fin = new Date(`${fecha_fin}T12:00:00`);
  const diasParaVencer = Math.round((fin - today) / DAY);
  const estatus = i === 7 ? "CANCELADA" : diasParaVencer < 0 ? "VENCIDA" : diasParaVencer <= 30 ? "POR VENCER" : "VIGENTE";

  const poliza = {
    id: i + 1,
    constancia,
    numero_poliza: `AUR-${yy}${String(folio).padStart(6, "0")}`,
    tipo_poliza: cobertura.grupo_id === 1 ? "SERVICIO PUBLICO" : cobertura.grupo_id === 2 ? "PLATAFORMA" : "PARTICULAR",
    aseguradora: "AURA",
    cliente_id: cliente.id,
    cobertura_id: cobertura.id,
    oficina_id: oficina.id,
    vendedor_id: vendedores.filter((v) => v.oficina === oficina.id)[i % 2].id,
    creado_por: operador.id,
    vehiculo_amis_id: vehiculo.id,
    anio: vehiculo.anio,
    placas: placas(),
    num_serie: vin(),
    num_motor: `M${between(100000, 999999)}`,
    estado_serie: "VALIDA",
    fecha_inicio,
    fecha_fin,
    hora_inicio: "12:00",
    hora_fin: "12:00",
    forma_pago,
    estatus,
    canal_origen: pick(["MOSTRADOR", "MOSTRADOR", "WHATSAPP", "REFERIDO"]),
    conductor_habitual: `${cliente.nombre} ${cliente.apellido}`,
    conductor_edad: between(23, 61),
    conductor_sexo: pick(["M", "M", "F"]),
    concesionario_id: null,
    notas: null,
    created_at: `${fecha_inicio}T${String(between(9, 18)).padStart(2, "0")}:${String(between(0, 59)).padStart(2, "0")}:00.000Z`,
  };
  polizas.push(poliza);
  folio++;

  const cuotas = PLAN_PAGOS[forma_pago];
  const monto = Math.round((cobertura.prima_total / cuotas) * 100) / 100;
  for (let n = 1; n <= cuotas; n++) {
    const vence = addMonths(fecha_inicio, (n - 1) * MESES_ENTRE_PAGOS[forma_pago]);
    const vencido = new Date(`${vence}T12:00:00`) < today;
    // Most past installments are paid; a few are left as debt on purpose.
    const pagado = n === 1 || (vencido && (i + n) % 7 !== 0);
    pagos.push({
      id: pagos.length + 1,
      poliza_id: poliza.id,
      num_cuota: n,
      monto,
      fecha_vencimiento: vence,
      fecha_pago: pagado ? vence : null,
      estatus: estatus === "CANCELADA" && !pagado ? "CANCELADO" : pagado ? "PAGADO" : vencido ? "ADEUDO" : "PENDIENTE",
      forma_pago: pagado ? pick(["EFECTIVO", "EFECTIVO", "TARJETA", "TRANSFERENCIA"]) : null,
      referencia: pagado ? `REF${between(100000, 999999)}` : null,
      descargado: pagado,
      created_at: poliza.created_at,
    });
  }
}

const polizas_historial = polizas.slice(0, 12).map((p, i) => ({
  id: i + 1,
  poliza_id: p.id,
  tipo_endoso: pick(["CAMBIO DE PLACAS", "CORRECCIÓN DE DATOS", "CAMBIO DE CONDUCTOR"]),
  notas: "Actualización solicitada por el asegurado.",
  cambiado_por: p.creado_por,
  cambiado_at: isoDateTime(-between(1, 60)),
}));

const renovaciones_seguimiento = polizas
  .filter((p) => p.estatus === "POR VENCER")
  .slice(0, 6)
  .map((p, i) => ({
    id: i + 1,
    poliza_id: p.id,
    resultado: pick(["LLAMADA", "INTERESADO", "SIN RESPUESTA"]),
    nota: "Se le recordó al cliente la fecha de vencimiento.",
    fecha_promesa: isoDate(between(1, 10)),
    created_at: isoDateTime(-between(1, 5)),
  }));

// ── Pólizas de otras aseguradoras (venta como agencia) ───────────────────────────

const polizas_amparo = [];
const pagos_amparo = [];
const comisiones_amparo = [];
for (let i = 0; i < 28; i++) {
  const oficina = oficinas[i % 3];
  const cliente = clientes[(i * 5) % clientes.length];
  const vendedor = vendedores.filter((v) => v.oficina === oficina.id)[i % 2];
  const prima_anual = between(5200, 14800);
  const forma_pago = pick(["CONTADO", "SEMESTRAL", "TRIMESTRAL", "MENSUAL"]);
  const cuotas = PLAN_PAGOS[forma_pago];
  const primer = Math.round(prima_anual / cuotas);
  const fecha_emision = isoDate(-between(1, 120));
  const efectivo = i % 3 === 0 ? 0 : primer;
  const p = {
    id: i + 1,
    poliza_id: null,
    oficina_id: oficina.id,
    aseguradora: pick(aseguradoras.slice(1)).nombre,
    numero_poliza: `${between(1000000, 9999999)}`,
    asegurado_nombre: `${cliente.nombre} ${cliente.apellido}`.toUpperCase(),
    cobertura: pick(["AMPLIA", "LIMITADA", "RC"]),
    tipo: "AUTO",
    ramo: "AUTOS",
    num_serie: vin(),
    vigencia_inicio: fecha_emision,
    fecha_emision,
    fecha_corte: fecha_emision,
    forma_pago,
    prima_anual,
    prima_primer_pago: primer,
    prima_primer_pago_neta: Math.round(primer / 1.16),
    efectivo,
    cheque: 0,
    tdc: i % 3 === 0 ? primer : 0,
    pol_pend_pago: false,
    registro_parcial: false,
    completado: true,
    num_cuota_pago: 1,
    vendedor_id: vendedor.id,
    vendedor_nombre: `${vendedor.nombre} ${vendedor.apellido}`,
    creado_por: oficina.id === 2 ? userBy("operador.norte").id : userBy("operador").id,
    cancelada: false,
    cancelada_motivo: null,
    perdida: false,
    perdida_nota: null,
    poliza_aura_estatus: null,
    comprobante_cheque_url: null,
    comprobante_tdc_url: null,
    created_at: `${fecha_emision}T11:00:00.000Z`,
  };
  polizas_amparo.push(p);
  for (let n = 1; n <= Math.min(cuotas, 2); n++) {
    pagos_amparo.push({
      id: pagos_amparo.length + 1,
      poliza_amparo_id: p.id,
      pago_id: null,
      num_cuota: n,
      fecha_recibido: n === 1 ? fecha_emision : null,
      comprobante_url: null,
      comprobante_cheque_url: null,
      comprobante_tdc_url: null,
      comprobante_vale_url: null,
      endoso_url: null,
    });
  }
  if (i % 2 === 0) {
    const bruta = Math.round(p.prima_primer_pago_neta * 0.12 * 100) / 100;
    comisiones_amparo.push({
      id: comisiones_amparo.length + 1,
      poliza_amparo_id: p.id,
      num_cuota: 1,
      porcentaje: 12,
      prima_neta_base: p.prima_primer_pago_neta,
      comision_bruta: bruta,
      impuesto: Math.round(bruta * 0.1 * 100) / 100,
      gastos_admin: 0,
      retenido: 0,
      monto: Math.round(bruta * 0.9 * 100) / 100,
      fecha_pago: isoDate(-between(0, 20)),
      pagado_con: "TRANSFERENCIA",
      folio: `COM-${String(comisiones_amparo.length + 1).padStart(4, "0")}`,
      origen: "AUTOMATICA",
      comprobante_url: null,
      created_at: isoDateTime(-between(0, 20)),
    });
  }
}

const comision_reglas = [
  { id: 1, ambito: "GLOBAL", clave: "default", porcentaje: 12, nota: "Comisión base de agencia", vigente_desde: isoDate(-400), created_at: isoDateTime(-400) },
  { id: 2, ambito: "ASEGURADORA", clave: "QUALITAS", porcentaje: 14, nota: null, vigente_desde: isoDate(-200), created_at: isoDateTime(-200) },
];

const comision_solicitudes = polizas_amparo.slice(1, 4).map((p, i) => ({
  id: i + 1,
  poliza_amparo_id: p.id,
  num_cuota: 1,
  monto: 450 + i * 120,
  motivo: "Comisión pendiente del primer pago",
  estatus: i === 0 ? "APROBADA" : "SOLICITADA",
  nota_resolucion: i === 0 ? "Validado contra estado de cuenta" : null,
  solicitado_por: userBy("operador").id,
  created_at: isoDateTime(-between(1, 15)),
  resuelto_at: i === 0 ? isoDateTime(-1) : null,
}));

// ── Siniestros ──────────────────────────────────────────────────────────────────

const TIPOS = ["Colisión", "Colisión", "Cristales", "Robo parcial", "Volcadura", "Atropello"];
// Estatus de la fila: confirmar el arribo pasa el siniestro directo a
// "En proceso" (ver services/evidencias.js); "Arribo" solo existe como paso
// de la línea de tiempo en siniestros_historial. Cada ajustador queda con 3
// casos abiertos (el máximo es 4) para que en la demo se pueda asignar.
const ESTATUS = ["Reportado", "Asignado", "En proceso", "Cerrado", "Cerrado", "Cerrado", "Cerrado"];
const FLUJO_SINIESTRO = ["Reportado", "Asignado", "Arribo", "En proceso", "Cerrado"];
const ubicaciones = [
  ["Av. Morelos y Calle Galeana", "Centro", 18.9218, -99.2341],
  ["Blvd. Cuauhnáhuac km 4", "Industrial", 18.9056, -99.1983],
  ["Av. Domingo Diez 1200", "Del Empleado", 18.9392, -99.2287],
  ["Calle Río Mayo 45", "Vista Hermosa", 18.9135, -99.2224],
  ["Paseo Cuauhnáhuac 300", "Jardines", 18.8995, -99.1902],
];
const ajustadores = usuarios.filter((u) => u.rol_id === rolId("AJUSTADOR"));
const vigentes = polizas.filter((p) => p.estatus === "VIGENTE" || p.estatus === "POR VENCER");

const siniestros = [];
const siniestros_historial = [];
const siniestros_costos = [];
const siniestros_encuesta = [];
for (let i = 0; i < 18; i++) {
  const poliza = vigentes[i % vigentes.length];
  const cliente = clientes.find((c) => c.id === poliza.cliente_id);
  const estatus = ESTATUS[i % ESTATUS.length];
  const ajustador = estatus === "Reportado" ? null : ajustadores[i % ajustadores.length];
  const [ubicacion, colonia, lat, lng] = ubicaciones[i % ubicaciones.length];
  const daysAgo = Math.floor(i * 2.3);
  const s = {
    id: i + 1,
    numero_siniestro: `S-${String(today.getFullYear()).slice(2)}-${String(i + 1).padStart(5, "0")}`,
    poliza_id: poliza.id,
    ajustador_id: ajustador?.id ?? null,
    estatus,
    tipo_siniestro: TIPOS[i % TIPOS.length],
    descripcion: pick([
      "Alcance en semáforo, daño en defensa trasera.",
      "Impacto lateral al incorporarse a la avenida.",
      "Rotura de parabrisas por objeto en carretera.",
      "Robo de espejos laterales estando estacionado.",
    ]),
    fecha_siniestro: isoDate(-daysAgo),
    hora_siniestro: `${String(between(7, 21)).padStart(2, "0")}:${String(between(0, 59)).padStart(2, "0")}`,
    hora_inicio_reporte: isoDateTime(-daysAgo, between(8, 20)),
    ubicacion,
    colonia,
    municipio: "Cuernavaca",
    estado: "Morelos",
    cp: "62000",
    arribo_lat: ["Arribo", "En proceso", "Cerrado"].includes(estatus) ? lat : null,
    arribo_lng: ["Arribo", "En proceso", "Cerrado"].includes(estatus) ? lng : null,
    arribo_fecha: null, // se calcula abajo, después de la hora del reporte
    conductor_nombre: `${cliente.nombre} ${cliente.apellido}`,
    conductor_telefono: cliente.telefono,
    conductor_sexo: "M",
    conductor_es_tercero: false,
    culpabilidad: estatus === "Cerrado" ? pick(["Asegurado", "Tercero", "Compartida"]) : null,
    clasificacion_siniestro: estatus === "Cerrado" ? pick(["Procedente", "Procedente", "Improcedente"]) : null,
    calificacion_siniestro: null,
    solicito_grua: i % 4 === 0,
    solicito_abogado: false,
    requiere_investigacion: false,
    vehiculo_monto_estimado_dano: between(3, 45) * 1000,
    conclusiones: estatus === "Cerrado" ? "Se emitió pase a taller y se cerró el reporte." : null,
    created_at: isoDateTime(-daysAgo, between(8, 20)),
  };
  // El ajustador llega entre 40 min y 2.5 h después de levantado el reporte.
  if (s.arribo_lat != null) {
    s.arribo_fecha = new Date(Date.parse(s.created_at) + (40 + ((i * 37) % 110)) * 60000).toISOString();
  }
  siniestros.push(s);

  // Horas del historial alineadas con el reporte y el arribo de la fila.
  const reporteMs = Date.parse(s.created_at);
  const arriboMs = s.arribo_fecha ? Date.parse(s.arribo_fecha) : null;
  const horaPaso = {
    Reportado: reporteMs,
    Asignado: reporteMs + 8 * 60000,
    Arribo: arriboMs,
    "En proceso": arriboMs != null ? arriboMs + 1000 : null,
    Cerrado: arriboMs != null ? arriboMs + (3 + (i % 3)) * 3600000 : null,
  };
  const pasos = FLUJO_SINIESTRO.slice(0, FLUJO_SINIESTRO.indexOf(estatus) + 1);
  pasos.forEach((paso, k) => {
    siniestros_historial.push({
      id: siniestros_historial.length + 1,
      siniestro_id: s.id,
      estatus_ant: k === 0 ? null : pasos[k - 1],
      estatus_nuevo: paso,
      notas: null,
      cambiado_at: new Date(horaPaso[paso] ?? reporteMs).toISOString(),
    });
  });

  if (estatus === "Cerrado" || estatus === "En proceso") {
    siniestros_costos.push({
      id: siniestros_costos.length + 1,
      siniestro_id: s.id,
      categoria_id: 1,
      categoria_nombre: "Reparación",
      descripcion: "Hojalatería y pintura",
      monto_estimado: s.vehiculo_monto_estimado_dano,
      monto: estatus === "Cerrado" ? s.vehiculo_monto_estimado_dano * 0.9 : null,
      estatus: estatus === "Cerrado" ? "PAGADO" : "PENDIENTE",
      servicio_id: 1,
      origen: "AJUSTADOR",
      origen_campo: null,
      origen_registro_id: null,
      fecha: isoDate(-daysAgo + 2),
      notas: null,
      created_at: isoDateTime(-daysAgo + 2),
    });
  }
  if (estatus === "Cerrado") {
    siniestros_encuesta.push({
      id: siniestros_encuesta.length + 1,
      siniestro_id: s.id,
      calificacion_reporte: between(4, 5),
      calificacion_ajustador: between(3, 5),
      motivo_calificacion_reporte: null,
      motivo_calificacion_ajustador: null,
      comentarios: pick(["Muy rápida la atención.", "El ajustador fue amable.", null]),
    });
  }
}

const direcciones = [
  ["Morelos", "Cuernavaca", "Centro", "62000"],
  ["Morelos", "Cuernavaca", "Las Palmas", "62050"],
  ["Morelos", "Cuernavaca", "Lomas de la Selva", "62270"],
  ["Morelos", "Jiutepec", "Centro", "62550"],
  ["Morelos", "Temixco", "Centro", "62580"],
  ["Ciudad de México", "Benito Juárez", "Del Valle", "03100"],
  ["Ciudad de México", "Coyoacán", "Del Carmen", "04100"],
].map(([estado, municipio, colonia, cp], i) => ({ id: i + 1, estado, municipio, colonia, cp }));

const servicios = [
  ["Taller Automotriz El Fénix", "taller", 1],
  ["Carrocerías Morelos", "taller", 2],
  ["Hospital General del Valle", "hospital", 6],
  ["Clínica Santa Fe", "hospital", 3],
  ["Grúas Express", "grua", 4],
].map(([nombre, tipo, dir], i) => ({
  id: i + 1,
  nombre,
  tipo,
  calle: `Av. ${pick(["Central", "Universidad", "Insurgentes"])} ${between(10, 900)}`,
  telefono: `777 ${between(100, 999)} ${between(1000, 9999)}`,
  direccion_id: dir,
  activo: true,
  created_at: isoDateTime(-300),
}));

const configuracion_costos = [
  { clave: "derechos_emision", valor: "450", tipo: "MONTO", descripcion: "Derechos de póliza", vigente_desde: isoDate(-500), updated_at: isoDateTime(-500) },
  { clave: "iva_pct", valor: "16", tipo: "PORCENTAJE", descripcion: "IVA", vigente_desde: isoDate(-500), updated_at: isoDateTime(-500) },
  { clave: "recargo_fraccionado_pct", valor: "6", tipo: "PORCENTAJE", descripcion: "Recargo por pago fraccionado", vigente_desde: isoDate(-500), updated_at: isoDateTime(-500) },
].map((r, i) => ({ id: i + 1, ...r }));

const configuracion_sistema = [
  { id: 1, clave: "comisiones_auto_desde", valor: isoDate(-180) },
  { id: 2, clave: "permitir_registro_parcial", valor: "1" },
];

export const seed = {
  auth_users,
  roles,
  oficinas,
  usuarios,
  aseguradoras,
  vendedores,
  grupos_coberturas,
  coberturas,
  cobertura_rubros,
  vehiculos_amis: vehiculos,
  motos_amis: [],
  clientes,
  concesionarios: [],
  polizas,
  pagos,
  polizas_historial,
  renovaciones_seguimiento,
  liberaciones_adeudo: [],
  polizas_amparo,
  pagos_amparo,
  comisiones_amparo,
  comision_reglas,
  comision_solicitudes,
  endosos_amparo: [],
  endosos_aura_amparo: [],
  corte_efectivo_entrega: [],
  siniestros,
  siniestros_historial,
  siniestros_costos,
  siniestros_encuesta,
  siniestros_documentos: [],
  siniestros_evidencias: [],
  siniestros_lesionados: [],
  siniestros_terceros: [],
  direcciones,
  servicios,
  configuracion_costos,
  configuracion_sistema,
};

/** Foreign keys that don't follow the `<tabla>_id` convention. */
export const relations = {
  "polizas_amparo.polizas": { table: "polizas", column: "poliza_id" },
  "polizas_amparo.aura": { table: "polizas", column: "poliza_id" },
  "polizas_amparo.vendedores": { table: "vendedores", column: "vendedor_id" },
  "polizas_amparo.creador": { table: "usuarios", column: "creado_por" },
  "polizas.usuarios": { table: "usuarios", column: "creado_por" },
  "polizas.creador": { table: "usuarios", column: "creado_por" },
  "pagos_amparo.pago_aura": { table: "pagos", column: "pago_id" },
  "pagos_amparo.pagos": { table: "pagos", column: "pago_id" },
  "comision_solicitudes.solicitante": { table: "usuarios", column: "solicitado_por" },
  "siniestros.usuarios": { table: "usuarios", column: "ajustador_id" },
  "siniestros.ajustador": { table: "usuarios", column: "ajustador_id" },
  "vendedores.oficinas": { table: "oficinas", column: "oficina" },
  "usuarios.roles": { table: "roles", column: "rol_id" },
};
