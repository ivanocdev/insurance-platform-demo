import { useState, useEffect, useCallback } from "react";
import { Paperclip, CreditCard, CheckCircle2, Loader2, Search, Lock } from "lucide-react";
import { supabase } from "../../supabaseClient";
import { traerTodo } from "../../utils/supabasePaginado";
import {
  subirComprobantePago,
  verComprobantePago,
  MAX_PAGO_COMPROBANTE_BYTES,
} from "../../services/comprobantesPagoAmparo";
import { hoyISO } from "../../utils/fecha";
import { usePagination } from "../../hooks/usePagination";
import Paginator from "../../components/Paginator";
import RegistrarCobroModal from "./RegistrarCobroModal";
import {
  oficinasDelCorte,
  filtrarOficinas,
  esSoloLecturaAmparo,
} from "../../services/oficinasCorte";
import {
  infoFila,
  cuotasDePoliza,
  recibidoEnAura,
  polizaCancelada,
  etiquetaCancelada,
} from "./cuotasAmparo";

const n = (v) => parseFloat(v) || 0;
const $ = (v) =>
  `$${n(v).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (d) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("es-MX", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : "—";
const HOY_ISO = hoyISO();

// Mismos 3 estatus que AURA ya trata como "bloqueada" en su propia
// sección de Pagos (operador/Pagos.jsx, analista/AnalistaPagos.jsx).
const ESTATUS_AURA_BLOQUEADOS = ["CANCELADA", "VENCIDA", "ANULADA", "ELIMINADA"];

function agruparPorPoliza(polizas) {
  const arr = polizas.map((p) => {
    const cuotas = cuotasDePoliza(p).sort((a, b) => a.num_cuota - b.num_cuota);
    const pendientes = cuotas.filter((c) => c._info.bucket === "PENDIENTE");
    const recibidos = cuotas.filter((c) => c._info.bucket === "RECIBIDO");
    const aplicados = cuotas.filter((c) => c._info.bucket === "APLICADO");
    const porCobrar = pendientes.reduce((s, c) => s + n(c._info.primaTotal), 0);
    const recibido = [...recibidos, ...aplicados].reduce(
      (s, c) => s + n(c._info.primaTotal),
      0,
    );
    const proxVence =
      pendientes
        .map((c) => c._info.vence)
        .filter(Boolean)
        .sort()[0] ?? null;
    // "perdida" (el cliente no volvió a pagar, se dio de baja la póliza en
    // AMPARO) y la cancelación en AMPARO se tratan igual que una
    // cancelación en AURA: se sigue mostrando como historial, pero ya no
    // se puede registrar ningún cobro.
    const cancelada =
      ESTATUS_AURA_BLOQUEADOS.includes(p.poliza_aura_estatus) ||
      !!p.perdida ||
      polizaCancelada(p);
    return {
      polizaId: p.id,
      poliza: p,
      cuotas,
      pendientes,
      recibidos,
      aplicados,
      porCobrar,
      recibido,
      proxVence,
      cancelada,
    };
  });
  arr.sort((a, b) => {
    if (!a.proxVence && !b.proxVence) return 0;
    if (!a.proxVence) return 1;
    if (!b.proxVence) return -1;
    return a.proxVence.localeCompare(b.proxVence);
  });
  return arr;
}

function CuotasDots({ cuotas }) {
  return (
    <div className="flex items-center gap-1">
      {cuotas.map((c) => {
        const b = c._info.bucket;
        const cls =
          b === "APLICADO"
            ? "bg-emerald-500"
            : b === "RECIBIDO"
              ? "bg-blue-400"
              : "bg-gray-200";
        return (
          <div
            key={c.id}
            className={`w-2 h-2 rounded-full ${cls}`}
            title={`Cuota ${c.num_cuota}: ${c._info.meta.label}`}
          />
        );
      })}
    </div>
  );
}

const FILTROS = [
  { k: "PENDIENTE", label: "Pendientes" },
  { k: "RECIBIDO", label: "Recibidos" },
  { k: "APLICADO", label: "Aplicados" },
  { k: "TODAS", label: "Todas" },
];

export default function PagosOperador({ usuario }) {
  const [polizas, setPolizas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);
  const [filtro, setFiltro] = useState("PENDIENTE");
  const [busqueda, setBusqueda] = useState("");
  const [modalPolizaId, setModalPolizaId] = useState(null);
  const [modalRow, setModalRow] = useState(null);
  const [modalAuraRow, setModalAuraRow] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const ids = (await oficinasDelCorte(usuario?.oficina_id)).map((o) => o.id);
      const data = await traerTodo(() => {
        let query = supabase
          .from("polizas_amparo")
          .select(
            `
            id, poliza_id, aseguradora, numero_poliza, asegurado_nombre,
            fecha_emision, fecha_corte, prima_primer_pago, prima_primer_pago_neta,
            efectivo, cheque, tdc, pol_pend_pago, poliza_aura_estatus, oficina_id,
            comprobante_cheque_url, comprobante_tdc_url,
            perdida, perdida_nota, registro_parcial, num_cuota_pago,
            cancelada, cancelada_motivo,
            pagos_amparo(*, pago_aura:pagos(monto, estatus, fecha_pago, fecha_vencimiento))
          `,
          )
          .order("fecha_emision", { ascending: true });
        // Pagos de toda la oficina (los lleva la encargada), más los de las
        // oficinas que le delegan su corte.
        return filtrarOficinas(query, "oficina_id", ids);
      });
      setPolizas(data);
      setErrorMsg(null);
    } catch (e) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  }, [usuario?.oficina_id]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const grupos = agruparPorPoliza(polizas);
  const porFiltro =
    filtro === "TODAS"
      ? grupos
      : grupos.filter((g) => g.cuotas.some((c) => c._info.bucket === filtro));
  const q = busqueda.trim().toLowerCase();
  const visibles = q
    ? porFiltro.filter((g) =>
        [g.poliza.numero_poliza, g.poliza.aseguradora, g.poliza.asegurado_nombre]
          .filter(Boolean)
          .some((v) => v.toLowerCase().includes(q)),
      )
    : porFiltro;
  const pendientesCount = grupos.reduce((s, g) => s + g.pendientes.length, 0);
  const grupoAbierto = grupos.find((g) => g.polizaId === modalPolizaId) ?? null;
  const {
    page,
    setPage,
    totalPages,
    paginated: visiblesPag,
    total,
  } = usePagination(visibles, 10);

  async function verComprobante(path) {
    try {
      await verComprobantePago(path);
    } catch (e) {
      setErrorMsg("No se pudo abrir el comprobante: " + e.message);
    }
  }

  // Refresca una cuota real dentro del árbol polizas → pagos_amparo tras
  // guardarla desde uno de los modales.
  function actualizarCuota(actualizado) {
    setPolizas((prev) =>
      prev.map((p) => {
        if (p.id !== actualizado.poliza_amparo_id) return p;
        const cuotas = p.pagos_amparo ?? [];
        const existe = cuotas.some((c) => c.id === actualizado.id);
        return {
          ...p,
          // Un cobro tardío de cuota 1 (póliza sin fila previa) CREA la
          // fila — hay que agregarla, no solo mapear las existentes.
          pagos_amparo: existe
            ? cuotas.map((c) =>
                c.id === actualizado.id ? { ...c, ...actualizado } : c,
              )
            : [...cuotas, actualizado],
        };
      }),
    );
  }

  // La póliza completa se dio por perdida — refresca el árbol para que se
  // vea bloqueada (gris) igual que una cancelada de AURA.
  function actualizarPolizaPerdida(polizaActualizada) {
    setPolizas((prev) =>
      prev.map((p) =>
        p.id === polizaActualizada.id ? { ...p, ...polizaActualizada } : p,
      ),
    );
  }

  async function handleAdelantar(c) {
    try {
      const { data, error } = await supabase
        .from("pagos_amparo")
        .update({ fecha_adelantado: HOY_ISO })
        .eq("id", c.id)
        .select()
        .single();
      if (error) throw error;
      actualizarCuota(data);
    } catch (e) {
      setErrorMsg("No se pudo adelantar la cuota: " + e.message);
    }
  }

  return (
    <div className="p-6 min-h-full bg-gray-50 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#1447e6] flex items-center gap-2">
          <CreditCard className="w-6 h-6" />
          Pagos
        </h1>
        <p className="text-gray-400 text-sm mt-0.5">
          Historial de cobros de tus pólizas — sube el comprobante cuando el
          cliente pague
        </p>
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

      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-100 flex-wrap">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por póliza, aseguradora o asegurado…"
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#1447e6]/15 focus:border-[#1447e6] bg-white"
            />
          </div>
          <div className="flex items-center gap-1 bg-gray-50 rounded-xl p-1 border border-gray-100 w-fit shrink-0">
            {FILTROS.map((f) => (
              <button
                key={f.k}
                type="button"
                onClick={() => setFiltro(f.k)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  filtro === f.k
                    ? "bg-[#1447e6] text-white shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                {f.label}
                {f.k === "PENDIENTE" && pendientesCount > 0 && (
                  <span
                    className={`ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${filtro === f.k ? "bg-white/20" : "bg-amber-100 text-amber-700"}`}
                  >
                    {pendientesCount}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16 gap-2 text-gray-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Cargando…
          </div>
        ) : visibles.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-emerald-600">
            <CheckCircle2 className="w-8 h-8" />
            <span className="text-sm font-semibold">
              Sin pólizas en este filtro.
            </span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  {[
                    "Póliza",
                    "Aseguradora",
                    "Asegurado",
                    "Cuotas",
                    "Recibido",
                    "Por cobrar",
                    "Próx. vence",
                    "Acción",
                  ].map((h) => (
                    <th
                      key={h}
                      className="text-left text-[10px] font-bold text-gray-400 uppercase tracking-wide px-4 py-2 whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {visiblesPag.map((g) => {
                  const p = g.poliza;
                  const cobradas = g.aplicados.length + g.recibidos.length;
                  return (
                    <tr
                      key={g.polizaId}
                      className={`transition-colors ${g.cancelada ? "opacity-60 bg-gray-50/80" : "hover:bg-gray-50/60"}`}
                    >
                      <td className="px-4 py-2 font-mono font-bold text-[#1447e6] whitespace-nowrap">
                        {p.numero_poliza || "—"}
                        {g.cancelada && (
                          <span className="ml-1.5 inline-flex items-center text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-600">
                            {p.cancelada
                              ? etiquetaCancelada(p)
                              : p.poliza_aura_estatus || "PERDIDA"}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-gray-700 whitespace-nowrap">
                        {p.aseguradora || "—"}
                      </td>
                      <td className="px-4 py-2 text-gray-700 whitespace-nowrap max-w-[160px] truncate">
                        {p.asegurado_nombre || "—"}
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-1.5">
                          <CuotasDots cuotas={g.cuotas} />
                          <span className="text-[11px] text-gray-500 tabular-nums">
                            {cobradas}/{g.cuotas.length}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2 text-right font-semibold text-emerald-700">
                        {$(g.recibido)}
                      </td>
                      <td className="px-4 py-2 text-right">
                        {g.cancelada ? (
                          <span className="text-gray-400 font-semibold">
                            Cancelada
                          </span>
                        ) : g.porCobrar > 0 ? (
                          <span className="font-bold text-amber-700">
                            {$(g.porCobrar)}
                          </span>
                        ) : (
                          <span className="text-emerald-600 font-semibold">
                            Al corriente
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-gray-500 whitespace-nowrap">
                        {fmt(g.proxVence)}
                      </td>
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => setModalPolizaId(g.polizaId)}
                          className="px-3 py-1.5 rounded-lg border border-[#1447e6]/20 text-[#1447e6] hover:bg-[#1447e6]/5 text-[11px] font-bold whitespace-nowrap"
                        >
                          Ver cuotas
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Paginator
              page={page}
              totalPages={totalPages}
              total={total}
              pageSize={10}
              onPage={setPage}
            />
          </div>
        )}
      </div>

      <ModalCuotasPoliza
        grupo={grupoAbierto}
        onClose={() => setModalPolizaId(null)}
        onVerComprobante={verComprobante}
        soloLectura={esSoloLecturaAmparo(usuario)}
        onMarcarRecibido={(c) => setModalRow(c)}
        onAdjuntarArchivo={(c) => setModalAuraRow(c)}
        onAdelantar={handleAdelantar}
      />

      <RegistrarCobroModal
        row={modalRow}
        usuario={usuario}
        onClose={() => setModalRow(null)}
        onSaved={(actualizado) => {
          actualizarCuota(actualizado);
          setModalRow(null);
        }}
        onPerdida={(polizaActualizada) => {
          actualizarPolizaPerdida(polizaActualizada);
          setModalRow(null);
          setModalPolizaId(null);
        }}
      />

      <ModalAdjuntarArchivo
        row={modalAuraRow}
        usuario={usuario}
        onClose={() => setModalAuraRow(null)}
        onSaved={(actualizado) => {
          actualizarCuota(actualizado);
          setModalAuraRow(null);
        }}
      />
    </div>
  );
}

// Modal de detalle: todas las cuotas de una póliza, con su acción individual
// (marcar recibido / adjuntar archivo AURA) — así la tabla principal se
// queda en una fila por póliza sin perder el detalle por cuota. Las filas
// virtuales (1er pago de pólizas que no son de AURA) no tienen acción:
// ese dato se edita desde "Completar", no desde aquí.
function ModalCuotasPoliza({
  grupo,
  soloLectura = false,
  onClose,
  onVerComprobante,
  onMarcarRecibido,
  onAdjuntarArchivo,
  onAdelantar,
}) {
  const [confirmandoAdelantoId, setConfirmandoAdelantoId] = useState(null);
  useEffect(() => {
    setConfirmandoAdelantoId(null);
  }, [grupo?.polizaId]);
  if (!grupo) return null;
  const p = grupo.poliza;
  const cobradas = grupo.aplicados.length + grupo.recibidos.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
          <div>
            <p className="text-sm font-bold text-[#1447e6]">Pagos y cuotas</p>
            <p className="text-xs text-gray-400 mt-0.5">
              Póliza{" "}
              <span className="font-mono font-bold">
                {p.numero_poliza || "—"}
              </span>{" "}
              · {p.asegurado_nombre || "—"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl hover:bg-gray-100 flex items-center justify-center text-gray-400"
          >
            ✕
          </button>
        </div>

        <div className="p-6 space-y-5">
          {grupo.cancelada && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-gray-100 border border-gray-200 text-gray-500 text-xs font-semibold">
              <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {p.cancelada ? (
                <>
                  Póliza cancelada — no se pueden registrar más cobros aquí.
                  {p.cancelada_motivo && <> Motivo: {p.cancelada_motivo}</>}
                </>
              ) : p.perdida ? (
                <>
                  Póliza dada de baja — el cliente no acudió a pagar. No se
                  pueden registrar más cobros aquí.
                  {p.perdida_nota && <> Nota: {p.perdida_nota}</>}
                </>
              ) : (
                <>
                  Póliza {p.poliza_aura_estatus} en AURA — no se pueden
                  registrar más cobros aquí.
                </>
              )}
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: "Recibido", value: $(grupo.recibido) },
              { label: "Por cobrar", value: $(grupo.porCobrar) },
              { label: "Cuotas", value: `${cobradas}/${grupo.cuotas.length}` },
            ].map((k) => (
              <div
                key={k.label}
                className="bg-gray-50 rounded-xl p-3 border border-gray-100"
              >
                <p className="text-[10px] text-gray-400 uppercase tracking-wide mb-0.5">
                  {k.label}
                </p>
                <p className="text-sm font-bold text-[#1447e6]">{k.value}</p>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            {grupo.cuotas.map((c) => {
              const {
                esAura,
                meta,
                primaTotal,
                primaNeta,
                vence,
                fecha,
                _saldoPendiente,
                _capturaLocal,
                _porCompletarAura,
              } = c._info;
              return (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-gray-200"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center text-xs font-bold shrink-0">
                      {c.num_cuota}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#13193a]">
                        {$(primaTotal)}
                        {!esAura && n(primaNeta) > 0 && (
                          <span className="text-xs text-gray-400 font-normal">
                            {" "}
                            · neta {$(primaNeta)}
                          </span>
                        )}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <p className="text-xs text-gray-400">
                          Vence {fmt(vence)}
                        </p>
                        {fecha && (
                          <>
                            <span className="text-gray-300">·</span>
                            <p className="text-xs text-blue-600">
                              Recibido {fmt(fecha)}
                            </p>
                          </>
                        )}
                        {/* Folio del cobro de esta cuota — es con el que la
                            empresa la ubica en el corte de su día, distinto
                            al folio con el que se registró la póliza. */}
                        {c.folio && (
                          <>
                            <span className="text-gray-300">·</span>
                            <p className="text-xs font-mono font-bold text-[#1447e6]">
                              {c.folio}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center text-[11px] font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap ${meta.cls}`}
                    >
                      {meta.label}
                    </span>
                    {c.comprobante_url && (
                      <button
                        type="button"
                        onClick={() => onVerComprobante(c.comprobante_url)}
                        className="text-[#1447e6] hover:text-[#0f36b3]"
                        title="Ver comprobante"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!soloLectura && (<>
                    {/* Cuota 1 virtual (póliza sin fila real en pagos_amparo —
                        p. ej. CONTADO de cualquier aseguradora) que quedó como
                        "pól. pend. pago": único caso en que una fila virtual
                        tiene acción, para poder ponerla al corriente otro día. */}
                    {c._virtual && !grupo.cancelada && _saldoPendiente && (
                      <button
                        type="button"
                        onClick={() => onMarcarRecibido(c)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold whitespace-nowrap"
                      >
                        Registrar cobro
                      </button>
                    )}
                    {!c._virtual &&
                      !grupo.cancelada &&
                      (esAura ? (
                        _capturaLocal && c.estatus === "RECIBIDO" ? (
                          // Cuota (1 "pago tardío" o 2+ "pago subsecuente")
                          // ya cobrada a mano por un operador AMPARO: el
                          // folio/monto/forma de pago no vienen sincronizados
                          // de AURA, así que se puede reabrir igual que un
                          // cobro propio. Los ya APLICADOS por el analista no
                          // traen este botón.
                          <button
                            type="button"
                            onClick={() => onMarcarRecibido(c)}
                            title="Corregir folio, monto o forma de pago de este cobro"
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold whitespace-nowrap"
                          >
                            Editar cobro
                          </button>
                        ) : (
                          <>
                            {!_saldoPendiente && !_porCompletarAura && (
                              <button
                                type="button"
                                onClick={() => onAdjuntarArchivo(c)}
                                className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 text-[11px] font-bold whitespace-nowrap"
                              >
                                {c.comprobante_url
                                  ? "Cambiar archivo"
                                  : "Adjuntar archivo"}
                              </button>
                            )}
                            {/* El cobro de una cuota AURA se recibe en AURA
                                (monto y fecha salen de ahí). Aquí solo se
                                completa folio / forma de pago / archivo, y
                                solo cuando AURA ya lo recibió. */}
                            {_porCompletarAura ? (
                              <button
                                type="button"
                                onClick={() => onMarcarRecibido(c)}
                                className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold whitespace-nowrap"
                              >
                                Completar pago
                              </button>
                            ) : (
                              ((c.num_cuota > 1 &&
                                c.estatus === "PENDIENTE" &&
                                !recibidoEnAura(c)) ||
                                _saldoPendiente) && (
                                <span
                                  className="text-[11px] font-semibold text-gray-400 whitespace-nowrap"
                                  title="Primero se recibe el pago en AURA; después aquí se completa folio y forma de pago"
                                >
                                  Se cobra en AURA
                                </span>
                              )
                            )}
                          </>
                        )
                      ) : (
                        c.estatus === "PENDIENTE" ? (
                          <>
                            {c.fecha_vencimiento > HOY_ISO &&
                              (c.fecha_adelantado === HOY_ISO ? (
                                <span className="text-[11px] font-semibold text-blue-600 whitespace-nowrap">
                                  Se cobra hoy
                                </span>
                              ) : confirmandoAdelantoId === c.id ? (
                                <span className="flex items-center gap-1.5">
                                  <span className="text-[11px] text-gray-500 whitespace-nowrap">
                                    ¿Traer al corte de hoy?
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onAdelantar(c);
                                      setConfirmandoAdelantoId(null);
                                    }}
                                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold whitespace-nowrap"
                                  >
                                    Sí, adelantar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmandoAdelantoId(null)
                                    }
                                    className="px-2.5 py-1 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 text-[11px] font-bold whitespace-nowrap"
                                  >
                                    Cancelar
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmandoAdelantoId(c.id)}
                                  className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold whitespace-nowrap"
                                  title="Traer esta cuota al corte de hoy para cobrarla antes de su fecha"
                                >
                                  Adelantar
                                </button>
                              ))}
                            <button
                              type="button"
                              onClick={() => onMarcarRecibido(c)}
                              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-bold whitespace-nowrap"
                            >
                              {c.num_cuota === 1
                                ? "Poner al corriente"
                                : "Registrar cobro"}
                            </button>
                          </>
                        ) : c.estatus === "RECIBIDO" ? (
                          // Cobro propio ya registrado: se puede reabrir para
                          // corregir monto / forma de pago / fecha mientras su
                          // corte (fecha de recibido + oficina) no esté cerrado.
                          // Los ya APLICADOS por el analista no traen este botón.
                          <button
                            type="button"
                            onClick={() => onMarcarRecibido(c)}
                            title="Corregir monto, forma de pago o fecha de este cobro"
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold whitespace-nowrap"
                          >
                            Editar cobro
                          </button>
                        ) : null
                      ))}
                    </>)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// Cuotas ligadas a un pago real de AURA (pago_aura_id): aquí solo se
// adjunta un archivo propio (ej. foto del depósito) — el estatus, monto y
// fecha de recibido los sigue controlando AURA, no se tocan desde aquí.
function ModalAdjuntarArchivo({ row, usuario, onClose, onSaved }) {
  const [comprobantePath, setComprobantePath] = useState(null);
  const [subiendo, setSubiendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!row) return;
    setComprobantePath(row.comprobante_url ?? null);
    setError(null);
  }, [row]);

  if (!row) return null;

  const { meta, primaTotal } = infoFila(row);
  const p = row.polizas_amparo ?? {};

  async function handleArchivo(file) {
    if (file.size > MAX_PAGO_COMPROBANTE_BYTES) {
      setError("El archivo es muy grande (máx. 8 MB).");
      return;
    }
    setError(null);
    setSubiendo(true);
    try {
      const basePath = `${usuario?.oficina_id ?? "sin-oficina"}/${row.poliza_amparo_id}/cuota-${row.num_cuota}-aura`;
      const path = await subirComprobantePago(basePath, file);
      setComprobantePath(path);
    } catch (e) {
      setError("No se pudo subir el archivo: " + e.message);
    } finally {
      setSubiendo(false);
    }
  }

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      const { data, error: err } = await supabase
        .from("pagos_amparo")
        .update({ comprobante_url: comprobantePath })
        .eq("id", row.id)
        .select()
        .single();
      if (err) throw err;
      onSaved(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
        <div className="px-6 py-4 border-b border-gray-100">
          <p className="text-sm font-bold text-[#1447e6]">Adjuntar archivo</p>
          <p className="text-xs text-gray-400 mt-0.5">
            Póliza{" "}
            <strong className="font-mono">{p.numero_poliza || "—"}</strong> ·
            Cuota {row.num_cuota}
          </p>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          <div className="rounded-xl bg-gray-50 border border-gray-100 px-4 py-3 space-y-1.5">
            <p className="text-[11px] text-gray-400">
              Este pago lo controla AURA — solo se puede adjuntar un archivo
              aquí.
            </p>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-600">Monto</span>
              <span className="text-sm font-bold text-[#1447e6]">
                {$(primaTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-600">
                Estatus en AURA
              </span>
              <span
                className={`inline-flex items-center text-[11px] font-semibold px-2.5 py-1 rounded-full border ${meta.cls}`}
              >
                {meta.label}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50/70 px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Paperclip className="w-4 h-4 shrink-0 text-gray-400" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-gray-600">Archivo</p>
                <p
                  className={`text-[11px] ${comprobantePath ? "text-emerald-600 font-semibold" : "text-gray-400"}`}
                >
                  {subiendo
                    ? "Subiendo…"
                    : comprobantePath
                      ? "✓ Archivo adjunto"
                      : "Opcional — sube foto o PDF"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {comprobantePath && !subiendo && (
                <button
                  type="button"
                  onClick={() => verComprobantePago(comprobantePath)}
                  className="text-xs font-bold text-[#1447e6] underline underline-offset-2"
                >
                  Ver
                </button>
              )}
              <label
                className={`text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                  subiendo
                    ? "bg-gray-200 text-gray-400 cursor-wait"
                    : comprobantePath
                      ? "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
                      : "bg-[#1447e6] text-white hover:bg-[#0f36b3]"
                }`}
              >
                {subiendo ? "..." : comprobantePath ? "Cambiar" : "Subir"}
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  capture="environment"
                  className="hidden"
                  disabled={subiendo}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) handleArchivo(f);
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={guardar}
              disabled={guardando || subiendo}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1447e6] hover:bg-[#0f36b3] text-white text-sm font-bold disabled:opacity-50"
            >
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
