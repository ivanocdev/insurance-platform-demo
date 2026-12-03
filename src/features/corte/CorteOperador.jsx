import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import {
  Paperclip,
  FileSpreadsheet,
  Printer,
  History,
  BadgeCheck,
  X,
  ChevronLeft,
  ChevronRight,
  Lock,
  Eye,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "../../supabaseClient";
import {
  subirComprobante,
  verComprobante as abrirComprobante,
  COMPROBANTE_BUCKET,
  MAX_COMPROBANTE_BYTES,
} from "../../services/comprobantesPago";
import {
  verDocumento,
  getDocumentoSignedUrl,
} from "../../services/documentacionPoliza";
import { exportarCorteExcel } from "../../services/corteExport";
import { fetchEndososManualesDia, aplanarAdjuntoAura } from "../../services/endososAmparo";
import { verComprobantePago } from "../../services/comprobantesPagoAmparo";
import { hoyISO } from "../../utils/fecha";
import { traerTodo } from "../../utils/supabasePaginado";
import CompletarPolizaModal, {
  CompletarBadge,
  FotosCarrusel,
} from "./CompletarPolizaModal";
import RegistrarCobroModal from "../pagos/RegistrarCobroModal";
import {
  fetchOficinas,
  oficinasDelCorte,
  filtrarOficinas,
  esSoloLecturaAmparo,
} from "../../services/oficinasCorte";
import {
  cobradoEnAura,
  recibidoEnAura,
  polizaCancelada,
  valePorMetodo,
  SELECT_POLIZA_VALE,
} from "../pagos/cuotasAmparo";

const DENOMINACIONES = [1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.5];
const HOY_ISO = hoyISO();

const n = (v) => parseFloat(v) || 0;
const $ = (v) => `$${n(v).toFixed(2)}`;

// "efectivo", "transf./dep.", "TDC" — de qué columna se restó un vale.
const ORIGEN_VALE = [
  ["efectivo", "efectivo"],
  ["cheque", "transf./dep."],
  ["tdc", "TDC"],
];
function origenVale(c) {
  const partes = valePorMetodo(c);
  return ORIGEN_VALE.filter(([k]) => partes[k] > 0)
    .map(([, label]) => label)
    .join(" + ");
}
const fmt = (d) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("es-MX", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "—";

// Convierte una cuota subsecuente (pagos_amparo, con su póliza padre ya
// unida) en una fila con la misma forma que un registro de polizas_amparo,
// para poder reutilizar exactamente las mismas columnas de la tabla —
// datos de la póliza de solo lectura (spread del padre) + los campos de
// cobro sobreescritos con los de ESTA cuota en particular.
function cuotaARow(c) {
  const p = c.polizas_amparo ?? {};
  return {
    ...p,
    id: `cuota-${c.id}`,
    // El folio de la PÓLIZA viene en el spread de `p`; se pisa con el de
    // ESTE cobro. Son movimientos distintos y cada uno cae en el corte de
    // su propio día — arrastrar el de la póliza era el bug que se corrige.
    folio: c.folio ?? null,
    _esCuotaSubsecuente: true,
    // Cuota 1 que se cobra en un corte posterior al de su emisión: quedó
    // como "pól. pend. pago" y el cliente pagó días después.
    _esPagoTardio: c.num_cuota === 1,
    _cuotaEstatus: c.estatus,
    _cuotaRaw: c,
    num_cuota_pago: c.num_cuota,
    prima_primer_pago: c.prima_total,
    prima_primer_pago_neta: c.prima_neta,
    vale: c.vale,
    efectivo: c.efectivo,
    cheque: c.cheque,
    tdc: c.tdc,
    pol_pend_pago: c.pol_pend_pago,
    autorizacion: c.autorizacion,
    // Observaciones del cobro (pagos_amparo.notas), no las de la póliza.
    observaciones: c.notas ?? null,
    comprobante_vale_url: c.comprobante_vale_url,
    comprobante_cheque_url: c.comprobante_cheque_url,
    comprobante_tdc_url: c.comprobante_tdc_url,
  };
}

// soloLectura: sin ninguna acción (administración vía /corte/ver, o una
// oficina cuyo corte lo hace otra — ver services/oficinasCorte.js).
// vistaAdmin: la abre administración (oculta el Historial del operador).
export default function CorteOperador({
  usuario,
  soloLectura: soloLecturaProp = false,
  vistaAdmin = false,
}) {
  const soloLectura = soloLecturaProp || esSoloLecturaAmparo(usuario);
  const [searchParams] = useSearchParams();
  const fechaCorte = searchParams.get("fecha") || HOY_ISO;
  const esHoy = fechaCorte === HOY_ISO;
  const fechaLabel = useMemo(
    () =>
      new Date(fechaCorte + "T00:00:00").toLocaleDateString("es-MX", {
        weekday: "long",
        day: "2-digit",
        month: "long",
        year: "numeric",
      }),
    [fechaCorte],
  );

  const [registros, setRegistros] = useState([]);
  const [cuotasDia, setCuotasDia] = useState([]); // pagos_amparo: cuotas subsecuentes que vencieron hoy, se adelantaron a hoy, o ya se cobraron hoy
  const [comisionesDia, setComisionesDia] = useState([]);
  const [notasEndoso, setNotasEndoso] = useState([]); // polizas_historial: endosos tipo A/C (no tocan primas) hechos este día
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [gastos, setGastos] = useState(0);
  const [vista, setVista] = useState("poliza"); // "poliza" | "pago"
  const [billetes, setBilletes] = useState(
    Object.fromEntries(DENOMINACIONES.map((d) => [d, ""])),
  );
  const [modalRow, setModalRow] = useState(null);
  const [modalCuota, setModalCuota] = useState(null);
  const [carruselIdentifRow, setCarruselIdentifRow] = useState(null);
  const [carruselFotosRow, setCarruselFotosRow] = useState(null);

  const [entregaEfectivo, setEntregaEfectivo] = useState(null);
  const [observaciones, setObservaciones] = useState("");
  const [subiendoEfectivo, setSubiendoEfectivo] = useState(false);
  const [tabEntrega, setTabEntrega] = useState("PERSONAL"); // "PERSONAL" | "DEPOSITO"
  const [previewEfectivo, setPreviewEfectivo] = useState(null); // { url, isPdf } | null
  const [cerrando, setCerrando] = useState(false);
  const [confirmandoCierre, setConfirmandoCierre] = useState(false);
  const [alertaIncompletas, setAlertaIncompletas] = useState(null); // array de registros incompletos | null
  const [notaIncompleto, setNotaIncompleto] = useState("");

  const oficina = usuario?.oficinas?.nombre ?? "OFICINA";
  // Oficinas que entran en este corte (la propia + las que le delegan su
  // corte) y, si esta oficina delega el suyo, quién lo hace.
  const [oficinasCorte, setOficinasCorte] = useState([]);
  const [corteLoHace, setCorteLoHace] = useState(null);
  const otrasOficinas = oficinasCorte.filter((o) => o.id !== usuario?.oficina_id);
  const nombreOtraOficina = (oficinaId) =>
    oficinaId != null && oficinaId !== usuario?.oficina_id
      ? (oficinasCorte.find((o) => o.id === oficinaId)?.nombre ?? "OTRA OFICINA").replace(/^AMPARO\s+/i, "")
      : null;
  const idsCorte = async () =>
    (await oficinasDelCorte(usuario?.oficina_id)).map((o) => o.id);

  // Quién emitió / capturó la póliza. En pólizas jaladas de AURA es el
  // operador que la emitió en AURA; en las de otras aseguradoras (captura
  // manual en /polizas) es la encargada que la registró en el corte.
  const nombreCreador = (r) => {
    const c = r?.creador;
    return c
      ? [c.nombre, c.apellido].filter(Boolean).join(" ").trim() || "—"
      : "—";
  };

  // Cuotas subsecuentes que vencieron hoy (o se adelantaron a hoy) se
  // muestran como filas estáticas más en la misma tabla — mismos
  // campos de cobro, pero la póliza (vigencia, vehículo, etc.) es de
  // solo lectura porque ya se registró antes. Cuentan para el efectivo
  // y demás totales de cobro del día (es dinero que sí se cobró hoy),
  // pero NO para "Prima T./Neta Anual" (eso es "venta nueva del día",
  // no se debe sumar otra vez cada vez que a una póliza vieja le toca
  // pagar) ni para el bloqueo de cierre por "pendientes de completar"
  // (esas filas no tienen concepto de completado — si el cliente no
  // vino, simplemente se sigue mostrando al día siguiente).
  const filasCuotas = cuotasDia.map((c) => {
    const row = cuotaARow(c);
    // "Por cobrar": cuota subsecuente que le toca cobrarse ESTE día (por su
    // vencimiento, o porque AURA ya registró el pago) y todavía NO se ha
    // cobrado. Si llegó a este corte por adelanto o ya se cobró (pago
    // tardío), NO lleva el color de alerta.
    // Cuota AURA que AURA ya recibió este día y aquí falta completar
    // (folio / forma de pago). Incluye la cuota 1 que quedó "pend. pago".
    row._porCompletarAura =
      c.estatus === "PENDIENTE" &&
      cobradoEnAura(c) &&
      c.pago_aura.fecha_pago === fechaCorte;
    row._cuotaPorCobrar =
      row._porCompletarAura ||
      ((c.num_cuota ?? 1) > 1 &&
        c.estatus === "PENDIENTE" &&
        c.fecha_recibido !== fechaCorte &&
        c.fecha_adelantado !== fechaCorte);
    return row;
  });
  const filasTabla = [...registros, ...filasCuotas];

  const totalEfectivo = filasTabla.reduce((s, r) => s + n(r.efectivo), 0);
  const totalVales = comisionesDia.reduce((s, c) => s + n(c.monto), 0);
  const totalTDC = filasTabla.reduce((s, r) => s + n(r.tdc), 0);
  const totalCheque = filasTabla.reduce((s, r) => s + n(r.cheque), 0);
  const polPendPago = filasTabla.reduce((s, r) => s + n(r.pol_pend_pago), 0);
  const sumaPrimerPago = filasTabla.reduce(
    (s, r) => s + n(r.prima_primer_pago),
    0,
  );
  const sumaPrimaAnual = registros.reduce((s, r) => s + n(r.prima_anual), 0);
  const sumaPrimaNeta = registros.reduce((s, r) => s + n(r.prima_neta), 0);
  const pendientes =
    registros.filter((r) => !r.completado).length +
    filasCuotas.filter((r) => r._porCompletarAura).length;

  // Cada vale (comisión) se resta de la forma de pago con la que se cobró
  // su cuota (ver valePorMetodo): los cobrados en efectivo bajan el
  // efectivo a entregar. Los Gastos SIEMPRE salen del efectivo. El Total
  // resta todos los vales y los gastos.
  const valesEfectivo = comisionesDia.reduce(
    (s, c) => s + valePorMetodo(c).efectivo,
    0,
  );
  const subEfectivo = totalEfectivo - valesEfectivo - n(gastos);
  const totalCobro =
    totalEfectivo + totalTDC + totalCheque - totalVales - n(gastos);
  const totalBilletes = DENOMINACIONES.reduce(
    (s, d) => s + n(billetes[d]) * d,
    0,
  );
  // La comparación es contra el efectivo cobrado — no contra totalCobro
  // (que además suma TDC y cheques, que no son billetes).
  const diferencia = +(totalBilletes - subEfectivo).toFixed(2);
  const efectivoBloqueado = totalEfectivo === 0;
  const tabEntregaMostrada = efectivoBloqueado ? "PERSONAL" : tabEntrega;
  const corteCerrado = !!entregaEfectivo?.cerrado;
  // Ninguna acción: corte cerrado o vista de solo lectura.
  const bloqueado = corteCerrado || soloLectura;

  // Gastos y billetes se guardan solos un momento después de escribirlos.
  // cajaGuardada = lo último leído/guardado en BD, para no reescribir al
  // cargar ni en cada render.
  const cajaGuardada = useRef(null);
  useEffect(() => {
    if (bloqueado || cajaGuardada.current === null) return;
    const actual = JSON.stringify(datosCaja());
    if (actual === cajaGuardada.current) return;
    const t = setTimeout(() => {
      cajaGuardada.current = actual;
      guardarObservaciones();
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gastos, billetes, bloqueado]);

  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const [delCorte, todas] = await Promise.all([
          oficinasDelCorte(usuario?.oficina_id),
          fetchOficinas(),
        ]);
        if (!activo) return;
        setOficinasCorte(delCorte);
        const propia = todas.find((o) => o.id === usuario?.oficina_id);
        setCorteLoHace(
          propia?.corte_oficina_id
            ? (todas.find((o) => o.id === propia.corte_oficina_id) ?? null)
            : null,
        );
      } catch (e) {
        if (activo) setErrorMsg(e.message);
      }
    })();
    return () => {
      activo = false;
    };
  }, [usuario?.oficina_id]);

  useEffect(() => {
    setLoading(true);
    cargar();
    cargarComisionesDia();
    cargarNotasEndoso();
    // cargarCuotasDia necesita saber si el corte de este día ya está
    // cerrado (no solo si es "hoy") — un corte de un día pasado que
    // sigue abierto (el operador se está poniendo al corriente) debe
    // seguir mostrando cuotas pendientes/vencidas igual que si fuera hoy.
    (async () => {
      const cerrado = await cargarEntregaEfectivo();
      await cargarCuotasDia(cerrado);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fechaCorte]);

  // Sincroniza el switch/preview con lo ya guardado para el día (si lo hay).
  // No exige que ya haya comprobante — un depósito puede quedar marcado
  // como decisión sin archivo todavía (se sube después).
  useEffect(() => {
    let activo = true;
    if (entregaEfectivo?.entrega === "DEPOSITO") {
      setTabEntrega("DEPOSITO");
      if (entregaEfectivo.comprobante_url) {
        supabase.storage
          .from(COMPROBANTE_BUCKET)
          .createSignedUrl(entregaEfectivo.comprobante_url, 3600)
          .then(({ data }) => {
            if (activo && data?.signedUrl) {
              setPreviewEfectivo({
                url: data.signedUrl,
                isPdf: entregaEfectivo.comprobante_url.endsWith(".pdf"),
              });
            }
          });
      } else {
        setPreviewEfectivo(null);
      }
    } else if (entregaEfectivo?.entrega === "PERSONAL") {
      setTabEntrega("PERSONAL");
    }
    return () => {
      activo = false;
    };
  }, [entregaEfectivo?.entrega, entregaEfectivo?.comprobante_url]);

  async function cargar() {
    try {
      let query = supabase
        .from("polizas_amparo")
        .select(
          "*, creador:usuarios!corte_registros_creado_por_fkey(nombre, apellido)",
        )
        .eq("fecha_corte", fechaCorte)
        .order("created_at", { ascending: true });
      // El corte es de toda la oficina (lo lleva el operador encargado), más
      // las oficinas que le delegan su corte.
      query = filtrarOficinas(query, "oficina_id", await idsCorte());
      const { data, error } = await query;
      if (error) throw error;
      setRegistros(data ?? []);
    } catch (e) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  }

  // Cuotas subsecuentes que pertenecen al corte de este día:
  //  - Ya cobradas ESE día (fecha_recibido = fechaCorte) — hecho histórico,
  //    aplica siempre, aunque el corte ya esté cerrado.
  //  - AURA ya la marcó como pagada/adeudo ese mismo día (pago_aura.
  //    fecha_pago = fechaCorte) pero AMPARO todavía no ha capturado su
  //    efectivo/cheque/tdc — se muestra igual que una cuota 1 recién
  //    creada, con acción pendiente de completar, en vez de quedar
  //    invisible hasta que alguien la busque manualmente en Pagos.
  //  - Todavía PENDIENTE, cuyo vencimiento es EXACTAMENTE este día, o que
  //    se adelantaron a este día. Ojo: es "=", no "<=" — con el histórico
  //    de AURA hay cientos de cuotas con vencimientos ya pasados, y si
  //    se usara "<=" todas esas se amontonarían en el corte de HOY cada
  //    vez que se abre; en vez de eso, cada una se queda en el corte del
  //    día que realmente le corresponde (aunque ya haya pasado — ahí se
  //    consulta con el selector de fecha) hasta que se registre su cobro.
  // Estas últimas dos solo aplican mientras el corte de este día siga
  // abierto — un corte ya cerrado se queda como registro histórico
  // congelado, sin "descubrir" pendientes nuevos cada vez que se abre.
  // Se excluyen las cuotas de pólizas dadas de baja (perdida). La cuota 1
  // nunca aparece aquí — se captura directo en polizas_amparo (vía
  // "Completar"), tanto para pólizas normales como para las vinculadas a
  // AURA, y el trigger de BD no genera ninguna fila en pagos_amparo
  // para ella salvo el link informativo de AURA (pago_aura_id). Por eso
  // la cuota 1 normalmente se descarta aquí — de lo contrario se contaría
  // dos veces (aquí y en `registros`). ÚNICA excepción: una cuota 1 que
  // quedó como "pól. pend. pago" al emitir y se liquidó otro día — ahí sí
  // tiene su propia fila de cobro (estatus RECIBIDO + fecha_recibido) y
  // debe entrar al corte de ese día, igual que un pago subsecuente.
  async function cargarCuotasDia(corteEstaCerrado) {
    try {
      // Paginado: la oficina 1 ya pasa de 1000 cuotas y PostgREST corta
      // ahí sin avisar — las de más no llegaban y faltaban en el corte.
      const ids = await idsCorte();
      const data = await traerTodo(() =>
        filtrarOficinas(
          supabase
            .from("pagos_amparo")
            .select(
              "*, polizas_amparo(*, creador:usuarios!corte_registros_creado_por_fkey(nombre, apellido)), pago_aura:pagos(fecha_pago, estatus, monto)",
            )
            .gte("num_cuota", 1),
          "oficina_id",
          ids,
        ),
      );
      const relevantes = (data ?? []).filter((c) => {
        // Cobro ya registrado ese día (RECIBIDO o ya APLICADO por el
        // analista — antes la cuota 1 desaparecía del corte al aplicarse).
        if (c.estatus !== "PENDIENTE")
          return !!c.fecha_recibido && c.fecha_recibido === fechaCorte;
        if (corteEstaCerrado) return false;
        const pc = c.polizas_amparo ?? {};
        // Póliza cancelada (AMPARO o AURA): sus cuotas pendientes ya no
        // se cobran — lo ya cobrado sí sigue saliendo (arriba).
        if (polizaCancelada(pc)) return false;
        // AURA ya recibió el pago: va al corte del día en que lo recibió
        // (no al de su vencimiento), para completar folio / forma de pago.
        if (cobradoEnAura(c)) {
          // La cuota 1 normal se completa en la póliza (polizas_amparo);
          // solo entra aquí si quedó "pól. pend. pago" al emitir.
          if (
            c.num_cuota === 1 &&
            !(n(pc.pol_pend_pago) > 0 && !pc.registro_parcial)
          )
            return false;
          return c.pago_aura.fecha_pago === fechaCorte;
        }
        // Cobrada en AURA antes de que existiera AMPARO: histórico.
        if (recibidoEnAura(c)) return false;
        if (c.num_cuota === 1) return false;
        return (
          c.fecha_vencimiento === fechaCorte ||
          c.fecha_adelantado === fechaCorte
        );
      });
      const filtradas = relevantes.filter(
        (c) => c.polizas_amparo && !c.polizas_amparo.perdida,
      );
      setCuotasDia(filtradas);
    } catch (e) {
      setErrorMsg(e.message);
    }
  }

  async function cargarComisionesDia() {
    try {
      let query = supabase
        .from("comisiones_amparo")
        .select(
          `id, folio, monto, fecha_pago, num_cuota, pagado_con, comprobante_url, poliza_amparo_id, polizas_amparo!inner(aseguradora, numero_poliza, vendedor_nombre, asegurado_nombre, creado_por, oficina_id, ${SELECT_POLIZA_VALE})`,
        )
        .eq("fecha_pago", fechaCorte);
      query = filtrarOficinas(query, "polizas_amparo.oficina_id", await idsCorte());
      const { data, error } = await query;
      if (error) throw error;
      setComisionesDia(data ?? []);
    } catch (e) {
      setErrorMsg(e.message);
    }
  }

  // Endosos tipo A (edición) y C (cancelación total) hechos este día en
  // la oficina — se muestran como notas informativas en gris, nunca
  // suman a ningún total. El tipo B (cancelación a prorrata) se excluye
  // porque ese sí toca primas y ya se refleja en su propio flujo.
  async function cargarNotasEndoso() {
    try {
      let query = supabase
        .from("polizas_historial")
        .select(
          "id, poliza_id, notas, cambiado_at, polizas!inner(numero_poliza, constancia, oficina_id), endosos_aura_amparo(folio, archivo_url)",
        )
        .in("tipo_endoso", ["A", "C"]);
      const ids = await idsCorte();
      query = filtrarOficinas(query, "polizas.oficina_id", ids);
      const { data, error } = await query;
      if (error) throw error;
      const delDia = (data ?? []).map(aplanarAdjuntoAura).filter(
        (r) =>
          r.cambiado_at &&
          new Date(r.cambiado_at).toLocaleDateString("en-CA") === fechaCorte,
      );
      // Endosos manuales (endosos_amparo) de esa fecha/oficina — ya vienen
      // con la forma de una nota de endoso, así se mezclan directo aquí y
      // el badge/tabla/Excel/PDF los toman sin cambios.
      const manuales = await fetchEndososManualesDia(fechaCorte, ids).catch(() => []);
      setNotasEndoso([...delDia, ...manuales]);
    } catch (e) {
      setErrorMsg(e.message);
    }
  }

  async function cargarEntregaEfectivo() {
    try {
      // Si el corte de esta oficina lo hace otra, la entrega es la de esa
      // otra — aquí solo importa si ya cerró (su dinero no es de esta vista).
      const todas = await fetchOficinas();
      const delegaEn = todas.find((o) => o.id === usuario?.oficina_id)
        ?.corte_oficina_id;
      let query = supabase
        .from("corte_efectivo_entrega")
        .select("*")
        .eq("fecha_corte", fechaCorte);
      // Una sola entrega por (fecha, oficina) — ya no se filtra por operador.
      const oficinaEntrega = delegaEn ?? usuario?.oficina_id;
      query = oficinaEntrega
        ? query.eq("oficina_id", oficinaEntrega)
        : query.is("oficina_id", null);
      const { data } = await query.maybeSingle();
      if (delegaEn) {
        setEntregaEfectivo(
          data ? { cerrado: data.cerrado, cerrado_at: data.cerrado_at } : null,
        );
        return !!data?.cerrado;
      }
      setEntregaEfectivo(data ?? null);
      // Gastos y conteo de billetes guardados (antes solo vivían en pantalla).
      const gastosBD = n(data?.gastos);
      const billetesBD = Object.fromEntries(
        DENOMINACIONES.map((d) => [d, data?.billetes?.[d] ?? ""]),
      );
      setGastos(gastosBD);
      setBilletes(billetesBD);
      cajaGuardada.current = JSON.stringify(datosCaja(gastosBD, billetesBD));
      // "Observaciones del corte" (lo que escribe el operador) vive en
      // nota_operador_cierre — ese campo ya existía justo para esto,
      // originalmente pensado solo para el cierre incompleto, pero es el
      // mismo texto que el operador ve en esta caja. "observaciones" es
      // un campo aparte: la nota con la que el admin regresa el corte.
      setObservaciones(data?.nota_operador_cierre ?? "");
      return !!data?.cerrado;
    } catch {
      // No bloquea el corte si esto falla — se puede definir después.
      return false;
    }
  }

  async function verComprobante(path) {
    try {
      await abrirComprobante(path);
    } catch (e) {
      setErrorMsg("No se pudo abrir el comprobante: " + e.message);
    }
  }

  async function verDoc(path) {
    try {
      await verDocumento(path);
    } catch (e) {
      setErrorMsg("No se pudo abrir el documento: " + e.message);
    }
  }

  function handlePolizaGuardada(data) {
    setRegistros((prev) => prev.map((r) => (r.id === data.id ? data : r)));
    setModalRow(null);
    setErrorMsg(null);
  }

  function handleCuotaGuardada(data) {
    setCuotasDia((prev) =>
      prev
        .map((c) => (c.id === data.id ? { ...c, ...data } : c))
        // Si al editar el cobro se le cambió la fecha de recibido a otro día,
        // ya pertenece al corte de esa fecha y deja de aparecer en este.
        .filter(
          (c) =>
            c.id !== data.id ||
            !data.fecha_recibido ||
            data.fecha_recibido === fechaCorte,
        ),
    );
    setModalCuota(null);
    setErrorMsg(null);
  }

  // La póliza completa se dio por perdida — ninguna de sus cuotas debe
  // seguir apareciendo como pendiente de cobrar en Pólizas del día.
  function handleCuotaPerdida(polizaActualizada) {
    setCuotasDia((prev) =>
      prev.filter((c) => c.poliza_amparo_id !== polizaActualizada.id),
    );
    setModalCuota(null);
    setErrorMsg(null);
  }

  // Gastos y conteo de billetes — se guardan con el corte para que no se
  // pierdan al recargar y administración los vea.
  function datosCaja(g = gastos, b = billetes) {
    const conteo = Object.fromEntries(
      Object.entries(b).filter(([, v]) => n(v) > 0).map(([d, v]) => [d, n(v)]),
    );
    return {
      gastos: n(g),
      billetes: Object.keys(conteo).length ? conteo : null,
    };
  }

  async function guardarEntrega({ entrega, comprobante_url }) {
    try {
      const payload = {
        fecha_corte: fechaCorte,
        oficina_id: usuario?.oficina_id ?? null,
        operador_id: usuario?.id ?? null,
        entrega,
        comprobante_url,
        decidido_por: usuario?.id ?? null,
        nota_operador_cierre: observaciones || null,
        ...datosCaja(),
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from("corte_efectivo_entrega")
        .upsert(payload, { onConflict: "fecha_corte,oficina_id" })
        .select()
        .single();
      if (error) throw error;
      setEntregaEfectivo(data);
    } catch (e) {
      setErrorMsg("No se pudo guardar la entrega de efectivo: " + e.message);
    }
  }

  // Se guardan al perder el foco (no hasta cerrar el corte) para que no se
  // pierdan si el operador navega a otra pestaña antes de cerrar.
  async function guardarObservaciones() {
    if (bloqueado) return;
    try {
      const payload = {
        fecha_corte: fechaCorte,
        oficina_id: usuario?.oficina_id ?? null,
        operador_id: usuario?.id ?? null,
        entrega: entregaEfectivo?.entrega ?? null,
        comprobante_url: entregaEfectivo?.comprobante_url ?? null,
        decidido_por: entregaEfectivo?.decidido_por ?? usuario?.id ?? null,
        nota_operador_cierre: observaciones || null,
        ...datosCaja(),
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from("corte_efectivo_entrega")
        .upsert(payload, { onConflict: "fecha_corte,oficina_id" })
        .select()
        .single();
      if (error) throw error;
      setEntregaEfectivo(data);
    } catch (e) {
      setErrorMsg("No se pudo guardar el corte: " + e.message);
    }
  }

  function handleCerrarCorte() {
    // Pólizas sin completar + cobros que AURA ya recibió este día y aquí
    // no se han completado (ese dinero no cuadraría en la caja).
    const incompletas = [
      ...registros.filter((r) => !r.completado),
      ...filasCuotas.filter((r) => r._porCompletarAura),
    ];
    if (incompletas.length > 0) {
      setNotaIncompleto("");
      setAlertaIncompletas(incompletas);
      return;
    }
    setErrorMsg(null);
    setConfirmandoCierre(true);
  }

  async function confirmarCierre(extra = {}) {
    setConfirmandoCierre(false);
    setCerrando(true);
    try {
      const payload = {
        fecha_corte: fechaCorte,
        oficina_id: usuario?.oficina_id ?? null,
        operador_id: usuario?.id ?? null,
        entrega: entregaEfectivo?.entrega ?? null,
        comprobante_url: entregaEfectivo?.comprobante_url ?? null,
        decidido_por: entregaEfectivo?.decidido_por ?? usuario?.id ?? null,
        cerrado: true,
        cerrado_por: usuario?.id ?? null,
        cierre_incompleto: extra?.cierreIncompleto ?? false,
        // Si es cierre incompleto, la justificación de esa alerta manda;
        // si no, se guarda lo que el operador ya tenía escrito en
        // "Observaciones del corte".
        nota_operador_cierre: extra?.notaOperador ?? (observaciones || null),
        // Cada (re)cierre entra fresco a revisión — si admin ya lo había
        // regresado o aprobado antes, no debe quedar pegado a ese estatus
        // viejo ahora que se vuelve a cerrar.
        estatus_revision: "PENDIENTE",
        ...datosCaja(),
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await supabase
        .from("corte_efectivo_entrega")
        .upsert(payload, { onConflict: "fecha_corte,oficina_id" })
        .select()
        .single();
      if (error) throw error;
      setEntregaEfectivo(data);
      setAlertaIncompletas(null);
    } catch (e) {
      setErrorMsg("No se pudo cerrar el corte: " + e.message);
    } finally {
      setCerrando(false);
    }
  }

  function handleSolicitarCierreIncompleto() {
    if (!notaIncompleto.trim()) return;
    confirmarCierre({
      cierreIncompleto: true,
      notaOperador: notaIncompleto.trim(),
    });
  }

  function datosCorteExport() {
    return {
      // creador_nombre aplanado para el Excel/PDF (el objeto anidado
      // `creador` no le sirve al escritor de celdas por clave).
      registros: filasTabla.map((r) => ({
        ...r,
        creador_nombre: nombreCreador(r) === "—" ? "" : nombreCreador(r),
      })),
      comisiones: comisionesDia,
      notasEndoso,
      billetes,
      observaciones,
      oficina,
      fechaLabel,
      fechaIso: fechaCorte,
      generadoPor: usuario?.nombre ?? "—",
      totales: {
        efectivo: totalEfectivo,
        vale: totalVales,
        tdc: totalTDC,
        cheque: totalCheque,
        gastos,
        subEfectivo,
        totalCobro,
        polPendPago,
        primaAnual: sumaPrimaAnual,
        primaNeta: sumaPrimaNeta,
        primerPago: sumaPrimerPago,
        totalBilletes,
        diferencia,
      },
    };
  }

  function handleImprimir() {
    const { totales, ...resto } = datosCorteExport();
    const payload = {
      ...resto,
      generadoPor: usuario?.nombre ?? "—",
      cerrado: corteCerrado,
      cerradoAt: entregaEfectivo?.cerrado_at
        ? new Date(entregaEfectivo.cerrado_at).toLocaleString("es-MX", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          })
        : null,
      entregaTipo: entregaEfectivo?.entrega ?? null,
      impresoEn: new Date().toLocaleString("es-MX", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
      totales,
    };
    try {
      localStorage.setItem("corte_pdf_data", JSON.stringify(payload));
      window.open("/aura/corte-preview", "_blank");
    } catch (e) {
      setErrorMsg("No se pudo generar el PDF: " + e.message);
    }
  }

  function handleExportarExcel() {
    try {
      exportarCorteExcel(datosCorteExport());
    } catch (e) {
      setErrorMsg("No se pudo generar el Excel: " + e.message);
    }
  }

  function handleTabEntrega(tipo) {
    setTabEntrega(tipo);
    if (tipo === "PERSONAL") {
      setPreviewEfectivo(null);
      if (entregaEfectivo?.entrega !== "PERSONAL") {
        guardarEntrega({ entrega: "PERSONAL", comprobante_url: null });
      }
    } else if (tipo === "DEPOSITO") {
      // Se guarda la decisión de inmediato, aunque todavía no haya
      // comprobante — así se puede cerrar el corte y subirlo después.
      if (entregaEfectivo?.entrega !== "DEPOSITO") {
        guardarEntrega({
          entrega: "DEPOSITO",
          comprobante_url: entregaEfectivo?.comprobante_url ?? null,
        });
      }
    }
  }

  async function handleComprobanteEfectivo(file) {
    if (!file) return;
    if (file.size > MAX_COMPROBANTE_BYTES) {
      setErrorMsg("El archivo es muy grande (máx. 8 MB).");
      return;
    }
    setPreviewEfectivo({
      url: URL.createObjectURL(file),
      isPdf: file.type === "application/pdf",
    });
    setSubiendoEfectivo(true);
    try {
      const basePath = `${usuario?.oficina_id ?? "sin-oficina"}/${fechaCorte}/efectivo-deposito`;
      const path = await subirComprobante(basePath, file);
      if (corteCerrado) {
        // El corte ya está cerrado — solo se permite completar el
        // comprobante de depósito que quedó pendiente, vía RPC.
        if (!entregaEfectivo?.id)
          throw new Error("No se encontró el registro del corte.");
        const { data, error } = await supabase.rpc(
          "subir_comprobante_efectivo_corte",
          {
            p_entrega_id: entregaEfectivo.id,
            p_comprobante_url: path,
          },
        );
        if (error) throw error;
        setEntregaEfectivo(Array.isArray(data) ? data[0] : data);
      } else {
        await guardarEntrega({ entrega: "DEPOSITO", comprobante_url: path });
      }
    } catch (e) {
      setErrorMsg("No se pudo subir el comprobante: " + e.message);
      setPreviewEfectivo(null);
    } finally {
      setSubiendoEfectivo(false);
    }
  }

  const iResumen =
    "w-full px-2 py-1.5 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#1447e6]/15 focus:border-[#1447e6] tabular-nums";

  const filaBillete = (d) => {
    const cant = parseFloat(billetes[d]) || 0;
    const subtot = cant * d;
    return (
      <div key={d} className="grid grid-cols-3 gap-2 items-center">
        <div className="flex items-center gap-2">
          <div className="w-12 h-6 rounded-lg bg-gray-100 flex items-center justify-center text-xs font-bold text-gray-600 border border-gray-200">
            ${d < 1 ? d.toFixed(2) : d}
          </div>
          <span className="text-xs text-gray-400">×</span>
        </div>
        <input
          type="number"
          min="0"
          step="1"
          placeholder="0"
          value={billetes[d]}
          disabled={bloqueado}
          onChange={(e) => setBilletes((b) => ({ ...b, [d]: e.target.value }))}
          className={
            iResumen +
            " text-center py-1 disabled:opacity-50 disabled:cursor-not-allowed"
          }
        />
        <p className="text-xs font-bold text-[#1447e6] text-right tabular-nums">
          {subtot > 0 ? `$${subtot.toFixed(2)}` : "—"}
        </p>
      </div>
    );
  };

  const TH = ({ children, rowSpan, colSpan, blue }) => (
    <th
      rowSpan={rowSpan}
      colSpan={colSpan}
      className={[
        "text-center text-[10px] font-bold uppercase tracking-wide px-3 border-r border-gray-100 last:border-r-0 whitespace-nowrap",
        blue
          ? "text-blue-500 bg-blue-50/40 py-1.5"
          : "text-gray-500 py-2 align-middle",
        colSpan ? "text-center border-b border-gray-200" : "",
      ].join(" ")}
    >
      {children}
    </th>
  );

  if (loading)
    return (
      <div className="flex items-center justify-center h-64 text-gray-400 text-sm gap-2">
        <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v8z"
          />
        </svg>
        Cargando corte del día…
      </div>
    );

  return (
    <div className="p-6 min-h-full bg-gray-50 space-y-3">
      {/* ── Header ── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#1447e6]">
            Corte Diario
            {!esHoy && (
              <span className="text-base font-semibold text-gray-400">
                {" "}
                · consulta
              </span>
            )}
          </h1>
          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            <span className="text-xs font-bold text-gray-500 bg-gray-100 px-3 py-1 rounded-full">
              {oficina}
            </span>
            <span className="inline-block text-xs text-gray-400 first-letter:uppercase">
              {fechaLabel}
            </span>
            <span className="text-xs text-gray-400">
              Generado por:{" "}
              <strong className="text-gray-600">
                {usuario?.nombre ?? "—"}
              </strong>
            </span>
            {corteCerrado && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-600 bg-gray-200 px-2.5 py-1 rounded-full">
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                Corte cerrado
                {entregaEfectivo?.cerrado_at && (
                  <>
                    {" "}
                    el{" "}
                    {new Date(entregaEfectivo.cerrado_at).toLocaleString(
                      "es-MX",
                      {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    )}
                  </>
                )}
              </span>
            )}
            {corteCerrado && entregaEfectivo?.cierre_incompleto && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full">
                <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                Cerrado incompleto — pendiente de liberación
              </span>
            )}
            {!corteCerrado &&
              entregaEfectivo?.estatus_revision === "REGRESADO" && (
                <span className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-full">
                  ↩ El admin regresó este corte — corrígelo y vuelve a cerrarlo
                </span>
              )}
          </div>
          {entregaEfectivo?.observaciones && (
            <p className="text-xs text-red-700 mt-2 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1.5 inline-block">
              <strong>Motivo del regreso:</strong> {entregaEfectivo.observaciones}
            </p>
          )}
          {soloLectura && (
            <p className="text-xs text-gray-600 mt-2 bg-gray-100 border border-gray-200 rounded-lg px-2.5 py-1.5 inline-block">
              <Eye className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-hidden="true" />
              <strong>Solo lectura</strong>
              {corteLoHace
                ? ` — el corte de esta oficina lo hace ${corteLoHace.nombre}.`
                : " — consulta del corte tal como lo ve la oficina."}
            </p>
          )}
          {otrasOficinas.length > 0 && (
            <p className="text-xs text-violet-700 mt-2 ml-2 bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-1.5 inline-block">
              Este corte incluye las pólizas de{" "}
              <strong>{otrasOficinas.map((o) => o.nombre).join(", ")}</strong>{" "}
              (en morado).
            </p>
          )}
          {entregaEfectivo?.notas_admin && (
            <p className="text-xs text-gray-500 mt-2 bg-gray-50 border border-gray-100 rounded-lg px-2.5 py-1.5 inline-block">
              <strong className="text-gray-600">Nota de administración:</strong>{" "}
              {entregaEfectivo.notas_admin}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!vistaAdmin && (
          <Link
            to="/corte/historial"
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <History className="w-4 h-4" />
            Historial
          </Link>
          )}
          {!bloqueado && (
            <button
              type="button"
              onClick={handleCerrarCorte}
              disabled={cerrando || filasTabla.length === 0}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              Cerrar corte
            </button>
          )}
          <button
            onClick={handleExportarExcel}
            disabled={filasTabla.length === 0}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Excel
          </button>
          <button
            onClick={handleImprimir}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700 flex items-center justify-between">
          {errorMsg}
          <button
            onClick={() => setErrorMsg(null)}
            className="text-red-400 hover:text-red-600 ml-3"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── Tabla (solo lectura) ── */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-gray-100 bg-[#1447e6] flex-wrap">
          <div className="flex items-center gap-3">
            <p className="text-sm font-bold text-white">Pólizas del día</p>
            <span className="text-white/50 text-xs">
              {filasTabla.length} registros
            </span>
            {pendientes > 0 && (
              <span className="text-[11px] font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-full">
                {pendientes} por completar
              </span>
            )}
            {notasEndoso.length > 0 && (
              <span className="text-[11px] font-bold text-white/70 bg-white/10 border border-white/20 px-2.5 py-1 rounded-full">
                {notasEndoso.length} {notasEndoso.length === 1 ? "endoso" : "endosos"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 bg-white/10 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setVista("poliza")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                vista === "poliza"
                  ? "bg-white text-[#1447e6]"
                  : "text-white/70 hover:text-white"
              }`}
            >
              Datos de póliza
            </button>
            <button
              type="button"
              onClick={() => setVista("pago")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                vista === "pago"
                  ? "bg-white text-[#1447e6]"
                  : "text-white/70 hover:text-white"
              }`}
            >
              Pago y respaldo
            </button>
          </div>
        </div>

        {vista === "poliza" ? (
          <div className="overflow-x-auto">
            <table className="text-xs w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <TH rowSpan={2}>No.</TH>
                  <TH rowSpan={2}>Aseguradora</TH>
                  <TH rowSpan={2}>Póliza</TH>
                  <TH rowSpan={2}>F. Emisión</TH>
                  <TH colSpan={2}>Vigencia</TH>
                  <TH rowSpan={2}>Folio</TH>
                  <TH rowSpan={2}>Vendedor</TH>
                  <TH rowSpan={2}>Asegurado</TH>
                  <TH rowSpan={2}>Prima T. Anual</TH>
                  <TH rowSpan={2}>Prima Neta Anual</TH>
                  <TH rowSpan={2}>Cuota</TH>
                  <TH rowSpan={2}>Pago</TH>
                  <TH rowSpan={2}>Cobertura</TH>
                  <TH colSpan={4}>Uso / Vehículo</TH>
                  <TH rowSpan={2}>Emitió / Capturó</TH>
                </tr>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <TH blue>Inicio</TH>
                  <TH blue>Fin</TH>
                  <TH blue>Placas</TH>
                  <TH blue>Tipo</TH>
                  <TH blue>Uso</TH>
                  <TH blue>Servicio</TH>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-50">
                {filasTabla.length === 0 && comisionesDia.length === 0 && notasEndoso.length === 0 && (
                  <tr>
                    <td
                      colSpan={19}
                      className="px-5 py-12 text-center text-sm text-gray-400"
                    >
                      {esHoy ? (
                        <>
                          Sin pólizas registradas hoy. Registra pólizas en la
                          sección <strong>Pólizas</strong>.
                        </>
                      ) : (
                        <>No registraste ninguna venta este día.</>
                      )}
                    </td>
                  </tr>
                )}

                {filasTabla.map((r, i) => (
                  <tr
                    key={r.id}
                    className={`transition-colors ${
                      r._cuotaPorCobrar
                        ? "bg-blue-100 hover:bg-blue-100/80"
                        : nombreOtraOficina(r.oficina_id)
                          ? "bg-violet-50 hover:bg-violet-100/70"
                          : r._esCuotaSubsecuente
                            ? "bg-amber-50/20 hover:bg-gray-50/60"
                            : "hover:bg-gray-50/60"
                    }`}
                  >
                    <td
                      className={`px-3 py-2.5 text-center font-bold ${
                        nombreOtraOficina(r.oficina_id)
                          ? "text-white bg-violet-500"
                          : "text-[#1447e6]"
                      }`}
                      title={nombreOtraOficina(r.oficina_id) ?? undefined}
                    >
                      {i + 1}
                    </td>
                    <td className="px-3 py-2.5 text-center font-semibold text-gray-700">
                      {r.aseguradora || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap font-mono font-bold text-[#1447e6]">
                      {r.numero_poliza || "—"}
                      {nombreOtraOficina(r.oficina_id) && (
                        <span className="ml-1.5 inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded-full align-middle whitespace-nowrap bg-violet-600 text-white font-sans">
                          {nombreOtraOficina(r.oficina_id)}
                        </span>
                      )}
                      {r._esCuotaSubsecuente && (
                        <span
                          className={`ml-1.5 inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded-full align-middle whitespace-nowrap ${
                            r._cuotaPorCobrar
                              ? "bg-blue-600 text-white"
                              : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {r._porCompletarAura
                            ? "por completar"
                            : r._cuotaPorCobrar
                            ? "por cobrar"
                            : r._esPagoTardio
                              ? "pago tardío"
                              : "pago subsecuente"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 whitespace-nowrap">
                      {fmt(r.fecha_emision)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 whitespace-nowrap bg-blue-50/20">
                      {fmt(r.vigencia_inicio)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 whitespace-nowrap bg-blue-50/20">
                      {fmt(r.vigencia_fin)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-gray-600">
                      {r.folio || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-700 whitespace-nowrap">
                      {r.vendedor_nombre || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-700 whitespace-nowrap">
                      {r.asegurado_nombre || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center font-semibold text-[#1447e6]">
                      {$(r.prima_anual)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-700">
                      {$(r.prima_neta)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-gray-500">
                      {r.num_cuota_pago ?? 1}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-emerald-700">
                      {$(r.prima_primer_pago)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 max-w-[110px] truncate">
                      {r.cobertura || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-gray-600 bg-blue-50/20">
                      {r.placas || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 bg-blue-50/20">
                      {r.tipo || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 bg-blue-50/20">
                      {r.uso || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 bg-blue-50/20">
                      {r.servicio || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-700 whitespace-nowrap">
                      {nombreCreador(r)}
                    </td>
                  </tr>
                ))}

                {/* Comisiones (vales) pagadas hoy — vienen de
                    comisiones_amparo filtradas por fecha_pago, no de las
                    pólizas del día. Salen aparte al final, en rojo
                    pastel, con "−" en la columna No. */}
                {comisionesDia.map((c) => {
                  const pc = c.polizas_amparo ?? {};
                  return (
                    <tr
                      key={`comision-${c.id}`}
                      className="bg-red-50/50 hover:bg-red-50/80 transition-colors"
                    >
                      <td className="px-3 py-2.5 text-center font-bold text-red-400">
                        −
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-red-500/80">
                        {pc.aseguradora || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap font-mono font-bold text-red-500/80">
                        {pc.numero_poliza || "—"}
                        {nombreOtraOficina(pc.oficina_id) && (
                          <span className="ml-1.5 inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded-full align-middle whitespace-nowrap bg-violet-600 text-white font-sans">
                            {nombreOtraOficina(pc.oficina_id)}
                          </span>
                        )}
                        <span className="ml-1.5 inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-200/50 text-red-600 align-middle whitespace-nowrap">
                          {c.num_cuota ? `comisión · cuota ${c.num_cuota}` : "comisión"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-400/80 whitespace-nowrap">
                        {fmt(c.fecha_pago)}
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300 whitespace-nowrap bg-red-50/40">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300 whitespace-nowrap bg-red-50/40">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-red-400/80">
                        {c.folio || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-500/80 whitespace-nowrap">
                        {pc.vendedor_nombre || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-500/80 whitespace-nowrap">
                        {pc.asegurado_nombre || "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-red-300">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-red-600">
                        -{$(c.monto)}
                        <span className="block text-[10px] font-semibold text-red-400">
                          de {origenVale(c)}
                        </span>
                        {c.comprobante_url && (
                          <button
                            type="button"
                            onClick={() => verComprobante(c.comprobante_url)}
                            title="Ver comprobante"
                            className="ml-1 align-middle text-red-500 hover:text-red-700 inline-flex"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300 max-w-[110px] truncate">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono text-red-300 bg-red-50/40">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300 bg-red-50/40">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300 bg-red-50/40">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300 bg-red-50/40">
                        —
                      </td>
                      <td className="px-3 py-2.5 text-center text-red-300">—</td>
                    </tr>
                  );
                })}

                {/* Notas de endoso (tipo A/C) — informativas, en gris, no
                    suman a ningún total. */}
                {notasEndoso.map((nt) => (
                  <tr key={`nota-${nt.id}`} className="bg-gray-100/60 hover:bg-gray-100/80 transition-colors">
                    <td className="px-3 py-2.5 text-center font-bold text-gray-400">•</td>
                    <td className="px-3 py-2.5 text-center text-gray-400">—</td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap font-mono font-bold text-gray-500">
                      {nt.polizas?.constancia || nt.polizas?.numero_poliza || "—"}
                      <span className="ml-1.5 inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-500 align-middle whitespace-nowrap">
                        endoso
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-400 whitespace-nowrap">
                      {fmt(new Date(nt.cambiado_at).toLocaleDateString("en-CA"))}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-300">—</td>
                    <td className="px-3 py-2.5 text-center text-gray-300">—</td>
                    <td className="px-3 py-2.5 text-center font-mono text-gray-500">
                      {nt.folio || "—"}
                    </td>
                    <td colSpan={12} className="px-3 py-2.5 text-left italic text-gray-500">
                      {nt.notas}
                      {nt.archivo_url && (
                        <button
                          type="button"
                          onClick={() => verComprobantePago(nt.archivo_url)}
                          className="ml-2 not-italic text-[11px] font-bold text-[#1447e6] underline underline-offset-2"
                        >
                          ver archivo
                        </button>
                      )}
                    </td>
                  </tr>
                ))}

                {(filasTabla.length > 0 || comisionesDia.length > 0) && (
                  <tr className="bg-[#1447e6]/5 font-bold border-t-2 border-[#1447e6]/20">
                    <td
                      colSpan={9}
                      className="px-3 py-3 text-right text-xs font-bold text-[#1447e6]"
                    >
                      TOTAL
                    </td>
                    <td className="px-3 py-3 text-right text-xs text-[#1447e6]">
                      {$(sumaPrimaAnual)}
                    </td>
                    <td className="px-3 py-3 text-right text-xs text-[#1447e6]">
                      {$(sumaPrimaNeta)}
                    </td>
                    <td />
                    <td className="px-3 py-3 text-right text-xs font-bold text-emerald-700">
                      {$(sumaPrimerPago)}
                    </td>
                    <td colSpan={6} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-xs w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  <TH rowSpan={2}>No.</TH>
                  <TH rowSpan={2}>Forma Pago</TH>
                  <TH colSpan={4}>Tipo de Pago</TH>
                  <TH rowSpan={2}>Pol.Pend.Pago</TH>
                  <TH rowSpan={2}>Teléfono</TH>
                  <TH rowSpan={2}>Observaciones</TH>
                  <TH colSpan={6}>Respaldo</TH>
                  <TH rowSpan={2}>Acción</TH>
                </tr>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <TH blue>Efectivo</TH>
                  <TH blue>Cheq/Dep</TH>
                  <TH blue>TDC</TH>
                  <TH blue>Autorización</TH>
                  <TH blue>Fotos</TH>
                  <TH blue>Fact.</TH>
                  <TH blue>T. Circ.</TH>
                  <TH blue>Identif.</TH>
                  <TH blue>Pol. Ant.</TH>
                  <TH blue>Otro</TH>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-50">
                {filasTabla.length === 0 && (
                  <tr>
                    <td
                      colSpan={18}
                      className="px-5 py-12 text-center text-sm text-gray-400"
                    >
                      {esHoy ? (
                        <>
                          Sin pólizas registradas hoy. Registra pólizas en la
                          sección <strong>Pólizas</strong>.
                        </>
                      ) : (
                        <>No registraste ninguna venta este día.</>
                      )}
                    </td>
                  </tr>
                )}

                {filasTabla.map((r, i) => (
                  <tr
                    key={r.id}
                    className={`transition-colors ${
                      r._cuotaPorCobrar
                        ? "bg-blue-100 hover:bg-blue-100/80"
                        : nombreOtraOficina(r.oficina_id)
                          ? "bg-violet-50 hover:bg-violet-100/70"
                          : r._esCuotaSubsecuente
                            ? "bg-amber-50/20 hover:bg-gray-50/60"
                            : "hover:bg-gray-50/60"
                    }`}
                  >
                    <td
                      className={`px-3 py-2.5 text-center font-bold ${
                        nombreOtraOficina(r.oficina_id)
                          ? "text-white bg-violet-500"
                          : "text-[#1447e6]"
                      }`}
                      title={nombreOtraOficina(r.oficina_id) ?? undefined}
                    >
                      {i + 1}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 whitespace-nowrap">
                      {r.forma_pago || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-emerald-700 bg-emerald-50/20">
                      {$(r.efectivo)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-500 bg-emerald-50/20">
                      {n(r.cheque) > 0 ? $(r.cheque) : "—"}
                      {r.comprobante_cheque_url && (
                        <button
                          type="button"
                          onClick={() =>
                            r._esCuotaSubsecuente
                              ? verComprobantePago(r.comprobante_cheque_url)
                              : verComprobante(r.comprobante_cheque_url)
                          }
                          title="Ver comprobante"
                          className="ml-1 align-middle text-[#1447e6] hover:text-[#0f36b3] inline-flex"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-500 bg-emerald-50/20">
                      {n(r.tdc) > 0 ? $(r.tdc) : "—"}
                      {r.comprobante_tdc_url && (
                        <button
                          type="button"
                          onClick={() =>
                            r._esCuotaSubsecuente
                              ? verComprobantePago(r.comprobante_tdc_url)
                              : verComprobante(r.comprobante_tdc_url)
                          }
                          title="Ver comprobante"
                          className="ml-1 align-middle text-[#1447e6] hover:text-[#0f36b3] inline-flex"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-500 bg-emerald-50/20">
                      {r.autorizacion || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-400">
                      {n(r.pol_pend_pago) > 0 ? $(r.pol_pend_pago) : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-600 whitespace-nowrap">
                      {r.telefono || "—"}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-400 max-w-[120px] truncate">
                      {r.observaciones || "—"}
                    </td>
                    {[
                      r.fotos_url,
                      r.factura_url,
                      r.t_circ_url,
                      r.identif_url,
                      r.pol_ant_url,
                      r.otro_url,
                    ].map((path, j) => (
                      <td
                        key={j}
                        className="px-3 py-2.5 text-center bg-amber-50/20"
                      >
                        {(Array.isArray(path) ? path.length > 0 : !!path) ? (
                          <button
                            type="button"
                            onClick={() =>
                              j === 0
                                ? setCarruselFotosRow(r)
                                : j === 3
                                  ? setCarruselIdentifRow(r)
                                  : verDoc(path)
                            }
                            title={
                              j === 0
                                ? "Ver fotos del vehículo"
                                : j === 3
                                  ? "Ver identificación"
                                  : j === 5 && r.otro_nota
                                    ? `Otro: ${r.otro_nota}`
                                    : "Ver documento"
                            }
                            className="text-amber-600 hover:text-amber-700 font-bold inline-flex"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                          </button>
                        ) : j === 0 && r.fotos_verificado ? (
                          <span
                            title={
                              r.fotos_verificado_nota
                                ? `Verificado: ${r.fotos_verificado_nota}`
                                : "Verificado"
                            }
                            className="text-emerald-600 inline-flex"
                          >
                            <BadgeCheck className="w-3.5 h-3.5" />
                          </span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 text-center">
                      {r._esCuotaSubsecuente ? (
                        r._cuotaEstatus === "PENDIENTE" ? (
                          r._cuotaRaw?.pago_aura_id && !r._porCompletarAura ? (
                            // Cuota AURA que AURA aún no recibe: el cobro se
                            // registra allá primero (monto y fecha salen de ahí).
                            <span
                              className="text-[11px] font-semibold text-gray-400 whitespace-nowrap"
                              title="Primero se recibe el pago en AURA; después aquí se completa folio y forma de pago"
                            >
                              Se cobra en AURA
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                !bloqueado && setModalCuota(r._cuotaRaw)
                              }
                              disabled={bloqueado}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-bold hover:bg-amber-600 disabled:opacity-50 transition-colors"
                            >
                              {r._porCompletarAura
                                ? "Completar pago"
                                : r.num_cuota_pago === 1
                                  ? "Poner al corriente"
                                  : "Registrar cobro"}
                            </button>
                          )
                        ) : r._cuotaEstatus === "RECIBIDO" ? (
                          // pagos_amparo.estatus solo llega a RECIBIDO desde
                          // RegistrarCobroModal — folio/monto/forma de pago
                          // siempre los capturó a mano un operador AMPARO,
                          // tenga o no pago_aura_id (pago tardío de cuota 1,
                          // o pago subsecuente de cuota 2+). Mientras el
                          // corte no esté cerrado se puede reabrir para
                          // corregir folio / monto / forma de pago (la fecha,
                          // si viene de AURA, queda fija dentro del modal).
                          // Los ya APLICADOS no se tocan.
                          <button
                            type="button"
                            onClick={() =>
                              !bloqueado && setModalCuota(r._cuotaRaw)
                            }
                            disabled={bloqueado}
                            title={
                              soloLectura
                                ? "Solo lectura"
                                : corteCerrado
                                  ? "Corte cerrado"
                                  : "Editar este cobro"
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100 disabled:opacity-50 disabled:hover:bg-emerald-50 transition-colors"
                          >
                            ✓ Cobrado
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold">
                            ✓ Cobrado
                          </span>
                        )
                      ) : (
                        <CompletarBadge
                          completado={r.completado}
                          onClick={() => !bloqueado && setModalRow(r)}
                        />
                      )}
                    </td>
                  </tr>
                ))}

                {filasTabla.length > 0 && (
                  <tr className="bg-[#1447e6]/5 font-bold border-t-2 border-[#1447e6]/20">
                    <td
                      colSpan={2}
                      className="px-3 py-3 text-right text-xs font-bold text-[#1447e6]"
                    >
                      TOTAL
                    </td>
                    <td className="px-3 py-3 text-right text-xs font-bold text-emerald-700">
                      {$(totalEfectivo)}
                    </td>
                    <td colSpan={13} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Resumen + Billetes ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-5 items-stretch">
        {/* Columna izquierda */}
        <div className="flex flex-col gap-5">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="bg-[#1447e6] px-5 py-3.5">
              <p className="text-sm font-bold text-white">Resumen de cobro</p>
              <p className="text-white/40 text-xs mt-0.5">
                Calculado automáticamente del registro del día
              </p>
            </div>
            <div className="p-5 space-y-1">
              {[
                { label: "Efectivo", value: totalEfectivo },
                { label: "T. Crédito / Débito", value: totalTDC },
                { label: "Fichas Cheques/Trans", value: totalCheque },
                { label: "Vales", value: totalVales },
              ].map((f) => (
                <div key={f.label} className="flex items-center gap-3">
                  <label className="text-xs font-bold text-gray-500 w-44 shrink-0">
                    {f.label}
                  </label>
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">
                      $
                    </span>
                    <input
                      readOnly
                      value={f.value.toFixed(2)}
                      className={
                        iResumen + " pl-7 bg-gray-50 cursor-default select-all"
                      }
                    />
                  </div>
                </div>
              ))}
              <div className="flex items-center gap-3">
                <label className="text-xs font-bold text-gray-500 w-44 shrink-0">
                  Gastos
                </label>
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">
                    $
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={gastos || ""}
                    disabled={bloqueado}
                    onChange={(e) => setGastos(parseFloat(e.target.value) || 0)}
                    className={
                      iResumen +
                      " pl-7 disabled:opacity-50 disabled:cursor-not-allowed"
                    }
                  />
                </div>
              </div>
              <div className="border-t border-gray-100 pt-3 space-y-2">
                {[
                  {
                    label: "Subtotal efectivo",
                    value: subEfectivo,
                    bold: false,
                    nota:
                      valesEfectivo > 0 || n(gastos) > 0
                        ? `Efectivo ${$(totalEfectivo)} − vales en efectivo ${$(valesEfectivo)} − gastos ${$(gastos)}`
                        : null,
                  },
                  { label: "Total", value: totalCobro, bold: true },
                  {
                    label: "Pólizas pend. pago",
                    value: polPendPago,
                    bold: false,
                    warn: true,
                  },
                ].map((row) => (
                  <div key={row.label}>
                    <div className="flex items-center justify-between">
                      <p
                        className={`text-xs ${row.warn ? "text-amber-600" : "text-gray-600"} ${row.bold ? "font-bold" : "font-medium"}`}
                      >
                        {row.label}
                      </p>
                      <p
                        className={`text-sm tabular-nums ${row.warn ? "text-amber-700" : row.bold ? "font-bold text-[#1447e6]" : "text-gray-700"}`}
                      >
                        ${row.value.toFixed(2)}
                      </p>
                    </div>
                    {row.nota && (
                      <p className="text-[11px] text-gray-400 tabular-nums">
                        {row.nota}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex flex-col flex-1">
            <label className="block text-[11px] font-bold text-[#1447e6] uppercase tracking-wide mb-2">
              Observaciones del corte
            </label>
            <textarea
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              onBlur={guardarObservaciones}
              placeholder="Observaciones generales del día, irregularidades, comentarios…"
              disabled={bloqueado}
              className="flex-1 w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-[#1447e6]/15 focus:border-[#1447e6] resize-none disabled:opacity-50 disabled:cursor-not-allowed"
            />
          </div>
        </div>

        {/* Corte de billetes / entrega de efectivo */}
        <div className="flex flex-col gap-5">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#1447e6]">
                Entrega de efectivo
              </p>
              <p className="text-[11px] text-gray-400 mt-0.5">
                {efectivoBloqueado ? (
                  "Sin efectivo que declarar todavía"
                ) : (
                  <>
                    Total:{" "}
                    <strong className="text-gray-600">
                      {$(subEfectivo)}
                    </strong>
                  </>
                )}
              </p>
            </div>
            <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1 shrink-0">
              <button
                type="button"
                disabled={efectivoBloqueado || bloqueado}
                onClick={() => handleTabEntrega("PERSONAL")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  efectivoBloqueado || bloqueado ? "cursor-not-allowed" : ""
                } ${
                  tabEntregaMostrada === "PERSONAL"
                    ? "bg-[#1447e6] text-white shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Efectivo
              </button>
              <button
                type="button"
                disabled={efectivoBloqueado || bloqueado}
                onClick={() => handleTabEntrega("DEPOSITO")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                  efectivoBloqueado || bloqueado
                    ? "text-gray-300 cursor-not-allowed"
                    : tabEntregaMostrada === "DEPOSITO"
                      ? "bg-[#1447e6] text-white shadow-sm"
                      : "text-gray-500 hover:text-gray-700"
                }`}
              >
                Depósito
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="bg-[#1447e6] px-5 py-3.5">
              <p className="text-sm font-bold text-white">Corte de efectivo</p>
              <p className="text-white/50 text-xs mt-0.5">
                {tabEntregaMostrada === "DEPOSITO"
                  ? "Comprobante del depósito"
                  : "Ingresa la cantidad de cada denominación"}
              </p>
            </div>
            <div className="p-5">
              {tabEntregaMostrada === "DEPOSITO" ? (
                <div className="h-48 mb-3">
                  {previewEfectivo ? (
                    <div className="relative h-full rounded-xl border border-gray-200 overflow-hidden bg-gray-50">
                      {previewEfectivo.isPdf ? (
                        <iframe
                          src={previewEfectivo.url}
                          title="Comprobante del depósito"
                          className="w-full h-full"
                        />
                      ) : (
                        <img
                          src={previewEfectivo.url}
                          alt="Comprobante del depósito"
                          className="w-full h-full object-contain"
                        />
                      )}
                      {subiendoEfectivo && (
                        <div className="absolute inset-0 bg-white/70 flex items-center justify-center text-xs font-semibold text-gray-500">
                          Subiendo…
                        </div>
                      )}
                      {!bloqueado && (
                        <label className="absolute bottom-2 right-2 text-xs font-bold px-3 py-1.5 rounded-lg bg-white/95 border border-gray-200 text-gray-600 hover:bg-white cursor-pointer shadow-sm">
                          Cambiar
                          <input
                            type="file"
                            accept="image/*,application/pdf"
                            capture="environment"
                            className="hidden"
                            disabled={subiendoEfectivo}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) handleComprobanteEfectivo(f);
                            }}
                          />
                        </label>
                      )}
                    </div>
                  ) : soloLectura ? (
                    <div className="h-full flex items-center justify-center rounded-xl border-2 border-dashed border-gray-200 bg-gray-50/60 text-xs font-semibold text-gray-400">
                      Sin comprobante de depósito
                    </div>
                  ) : (
                    <label
                      className={`h-full flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed transition-colors ${
                        subiendoEfectivo
                          ? "border-gray-200 bg-gray-50 cursor-wait"
                          : corteCerrado
                            ? "border-amber-300 hover:border-amber-400 bg-amber-50/60 cursor-pointer"
                            : "border-gray-300 hover:border-gray-400 bg-gray-50/60 cursor-pointer"
                      }`}
                    >
                      {corteCerrado && !subiendoEfectivo && (
                        <p className="text-[11px] font-bold text-amber-600 mb-1">
                          Corte cerrado — falta el comprobante
                        </p>
                      )}
                      <p className="text-xs font-bold text-gray-500">
                        {subiendoEfectivo ? "Subiendo…" : "Subir comprobante"}
                      </p>
                      <p className="text-[11px] text-gray-400">Foto o PDF</p>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        capture="environment"
                        className="hidden"
                        disabled={subiendoEfectivo}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) handleComprobanteEfectivo(f);
                        }}
                      />
                    </label>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mb-3">
                  <div className="space-y-1.5">
                    {DENOMINACIONES.slice(0, 5).map((d) => (
                      filaBillete(d)
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    {DENOMINACIONES.slice(5).map((d) => (
                      filaBillete(d)
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-gray-200 pt-4 space-y-2">
                {tabEntregaMostrada === "PERSONAL" && (
                  <div className="flex justify-between">
                    <p className="text-xs font-semibold text-gray-500">
                      Total billetes
                    </p>
                    <p className="text-sm font-bold text-[#1447e6] tabular-nums">
                      ${totalBilletes.toFixed(2)}
                    </p>
                  </div>
                )}
                <div className="flex justify-between">
                  <p className="text-xs font-semibold text-gray-500">
                    Efectivo a entregar
                  </p>
                  <p className="text-sm font-bold text-[#1447e6] tabular-nums">
                    ${subEfectivo.toFixed(2)}
                  </p>
                </div>
                {tabEntregaMostrada === "PERSONAL" && (
                  <div
                    className={`flex justify-between items-center p-3 rounded-xl border-2 ${
                      diferencia === 0
                        ? "bg-emerald-50 border-emerald-200"
                        : diferencia > 0
                          ? "bg-blue-50 border-blue-200"
                          : "bg-red-50 border-red-200"
                    }`}
                  >
                    <p className="text-xs font-bold">
                      {diferencia === 0
                        ? "✓ Sin diferencia"
                        : diferencia > 0
                          ? "Sobrante"
                          : "Faltante"}
                    </p>
                    <p
                      className={`text-lg font-bold tabular-nums ${
                        diferencia === 0
                          ? "text-emerald-700"
                          : diferencia > 0
                            ? "text-blue-700"
                            : "text-red-700"
                      }`}
                    >
                      {diferencia >= 0 ? "+" : ""}${diferencia.toFixed(2)}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <CompletarPolizaModal
        row={modalRow}
        usuario={usuario}
        onClose={() => setModalRow(null)}
        onSaved={handlePolizaGuardada}
      />

      <IdentificacionCarrusel
        row={carruselIdentifRow}
        onClose={() => setCarruselIdentifRow(null)}
      />

      <FotosCarrusel
        paths={
          Array.isArray(carruselFotosRow?.fotos_url)
            ? carruselFotosRow.fotos_url
            : carruselFotosRow?.fotos_url
              ? [carruselFotosRow.fotos_url]
              : []
        }
        open={!!carruselFotosRow}
        onClose={() => setCarruselFotosRow(null)}
      />

      <RegistrarCobroModal
        row={modalCuota}
        usuario={usuario}
        onClose={() => setModalCuota(null)}
        onSaved={handleCuotaGuardada}
        onPerdida={handleCuotaPerdida}
      />

      {/* ── Confirmar cierre del corte ── */}
      {confirmandoCierre && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
            <p className="text-sm font-bold text-[#1447e6] mb-2">
              ¿Cerrar el corte del día?
            </p>
            <p className="text-sm text-gray-500">
              Ya no podrás agregar, editar ni eliminar pólizas de hoy — solo
              consultarlas. Esta acción no se puede deshacer.
            </p>
            <div className="flex items-center justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setConfirmandoCierre(false)}
                className="px-5 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => confirmarCierre()}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition-all"
              >
                Sí, cerrar corte
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Alerta: pólizas incompletas al intentar cerrar ── */}
      {alertaIncompletas && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="p-6 pb-4">
              <p className="text-sm font-bold text-[#1447e6] mb-1">
                No puedes cerrar el corte todavía
              </p>
              <p className="text-sm text-gray-500">
                {alertaIncompletas.length === 1
                  ? "Este registro sigue sin completarse:"
                  : `Estos ${alertaIncompletas.length} registros siguen sin completarse:`}
              </p>
            </div>
            <div className="max-h-56 overflow-y-auto border-y border-gray-100 divide-y divide-gray-50">
              {alertaIncompletas.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setAlertaIncompletas(null);
                    if (r._esCuotaSubsecuente) setModalCuota(r._cuotaRaw);
                    else setModalRow(r);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-6 py-3 text-left hover:bg-gray-50 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-mono font-bold text-[#1447e6] truncate">
                      {r.numero_poliza || "—"}
                      {r._esCuotaSubsecuente && (
                        <span className="ml-1.5 font-sans text-[10px] font-semibold text-orange-600">
                          pago {r.num_cuota_pago} cobrado en AURA
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500 truncate">
                      {r.asegurado_nombre || "—"}
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-amber-600 shrink-0">
                    Completar →
                  </span>
                </button>
              ))}
            </div>
            <div className="px-6 pt-4">
              <label className="block text-[11px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
                Nota para solicitar cierre incompleto
              </label>
              <textarea
                value={notaIncompleto}
                onChange={(e) => setNotaIncompleto(e.target.value)}
                placeholder="Explica qué falta y por qué necesitas cerrar el corte así (ej. el cliente no entregó factura, no se presentó a pagar…)"
                className="w-full h-20 px-3 py-2 rounded-xl border border-gray-200 text-xs text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-amber-200 focus:border-amber-300 resize-none"
              />
            </div>
            <div className="flex items-center justify-between gap-3 p-6 pt-3">
              <button
                type="button"
                onClick={() => setAlertaIncompletas(null)}
                className="px-5 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-all"
              >
                Voy a completarlas
              </button>
              <button
                type="button"
                onClick={handleSolicitarCierreIncompleto}
                disabled={!notaIncompleto.trim() || cerrando}
                className="px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                Solicitar cierre incompleto
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Un solo botón de "Identificación" en la tabla abre esto — muestra frente y
// reverso (máximo 2 imágenes) como carrusel en vez de dos íconos aparte,
// porque son las dos caras del mismo documento, no dos documentos distintos.
function IdentificacionCarrusel({ row, onClose }) {
  const [slides, setSlides] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [indice, setIndice] = useState(0);

  useEffect(() => {
    if (!row) return;
    let activo = true;
    setCargando(true);
    setIndice(0);
    const paths = [
      { label: "Frente", path: row.identif_url },
      { label: "Reverso", path: row.identif_reverso_url },
    ].filter((s) => s.path);
    Promise.all(
      paths.map(async (s) => ({
        label: s.label,
        url: await getDocumentoSignedUrl(s.path),
      })),
    ).then((res) => {
      if (activo) {
        setSlides(res);
        setCargando(false);
      }
    });
    return () => {
      activo = false;
    };
  }, [row]);

  if (!row) return null;
  const actual = slides[indice];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <p className="text-sm font-bold text-[#1447e6]">
            Identificación
            {actual && slides.length > 1 ? ` — ${actual.label}` : ""}
          </p>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl hover:bg-gray-100 flex items-center justify-center text-gray-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="relative h-96 bg-gray-50 flex items-center justify-center">
          {cargando ? (
            <span className="text-xs text-gray-400">Cargando…</span>
          ) : actual ? (
            <img
              src={actual.url}
              alt={actual.label}
              className="w-full h-full object-contain"
            />
          ) : (
            <span className="text-xs text-gray-400">Sin imagen</span>
          )}
          {slides.length > 1 && !cargando && (
            <>
              <button
                type="button"
                onClick={() =>
                  setIndice((i) => (i === 0 ? slides.length - 1 : i - 1))
                }
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 shadow flex items-center justify-center text-gray-600 hover:bg-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setIndice((i) => (i === slides.length - 1 ? 0 : i + 1))
                }
                className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 shadow flex items-center justify-center text-gray-600 hover:bg-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
        {slides.length > 1 && (
          <div className="flex items-center justify-center gap-1.5 py-3">
            {slides.map((s, i) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setIndice(i)}
                title={s.label}
                className={`w-2 h-2 rounded-full transition-colors ${i === indice ? "bg-[#1447e6]" : "bg-gray-300"}`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
