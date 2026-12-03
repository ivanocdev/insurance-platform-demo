// ============================================================
// Seguimiento de renovaciones (operadora)
// Pólizas de la oficina que vencen en los próximos 30 días o que ya
// vencieron (último año) y siguen sin renovarse. Desde aquí la operadora
// manda WhatsApp, llama y registra el resultado de cada contacto.
// ============================================================
import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import Swal from "sweetalert2";
import { supabase } from "../../supabaseClient";
import { calcularEstatus } from "../../services/polizas";
import {
  idsRenovadas,
  fetchUltimosContactos,
  registrarContacto,
  RESULTADOS_CONTACTO,
  RESULTADO_POR_CLAVE,
  vehiculoTexto,
} from "../../services/renovaciones";
import { BotonesContacto, UltimoContacto } from "./ContactoRenovacion";
import { usePagination } from "../../hooks/usePagination";
import Paginator from "../../components/Paginator";
import {
  RefreshCw,
  Loader2,
  Search,
  Clock,
  AlertTriangle,
  CalendarCheck,
  PhoneOff,
  ClipboardEdit,
  X,
} from "lucide-react";

const DIAS_ADELANTE = 30;
const DIAS_ATRAS = 365;

// Fecha local YYYY-MM-DD (sin toISOString, que convierte a UTC).
function fechaLocalISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function diasHasta(fechaFin) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const fin = new Date(fechaFin + "T00:00:00");
  return Math.floor((fin - hoy) / 86_400_000);
}

function fmtFecha(str) {
  if (!str) return "—";
  return new Date(str + "T12:00:00").toLocaleDateString("es-MX", {
    day: "2-digit", month: "2-digit", year: "numeric",
  });
}

function DiasChip({ dias }) {
  let cls = "bg-gray-100 text-gray-600";
  let txt = `En ${dias} d.`;
  if (dias < 0) {
    cls = "bg-red-50 text-red-700";
    txt = `Venció hace ${Math.abs(dias)} d.`;
  } else if (dias === 0) {
    cls = "bg-red-100 text-red-700";
    txt = "Vence hoy";
  } else if (dias <= 7) {
    cls = "bg-amber-100 text-amber-700";
  }
  return (
    <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${cls}`}>
      {txt}
    </span>
  );
}

const nombreCliente = (p) =>
  [p.clientes?.nombre, p.clientes?.apellido].filter(Boolean).join(" ") || "—";

// Pólizas de la oficina (o de todas, si no hay oficina) que vencen en los
// próximos 30 días o vencieron en el último año y siguen sin renovarse, con su
// último contacto registrado.
async function cargarPendientes(oficinaId) {
  const hoy = new Date();
  const desde = fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - DIAS_ATRAS));
  const hasta = fechaLocalISO(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + DIAS_ADELANTE));

  let q = supabase
    .from("polizas")
    .select(`
      id, numero_poliza, constancia, estatus, fecha_inicio, fecha_fin,
      oficina_id, num_serie, placas, anio, notas,
      clientes(nombre, apellido, telefono),
      vehiculos_amis(marca, tipo)
    `)
    .gte("fecha_fin", desde)
    .lte("fecha_fin", hasta)
    .in("estatus", ["VIGENTE", "POR VENCER", "VENCIDA"])
    .order("fecha_fin", { ascending: true });
  if (oficinaId) q = q.eq("oficina_id", oficinaId);

  const { data, error } = await q;
  if (error) throw error;
  const candidatas = (data ?? []).map((p) => ({
    ...p,
    estatus: calcularEstatus(p.estatus, p.fecha_fin),
    dias: diasHasta(p.fecha_fin),
  }));

  const renovadas = await idsRenovadas(candidatas);
  const pendientes = candidatas.filter((p) => !renovadas.has(p.id));
  const ultimos = await fetchUltimosContactos(pendientes.map((p) => p.id));
  return { pendientes, ultimos };
}

// ── Modal: registrar contacto ───────────────────────────────────────────────
function ModalContacto({ poliza, usuario, onClose, onGuardado }) {
  const [resultado, setResultado] = useState("");
  const [nota, setNota] = useState("");
  const [fechaPromesa, setFechaPromesa] = useState("");
  const [guardando, setGuardando] = useState(false);

  const puedeGuardar =
    !!resultado && (resultado !== "PROMETIO_VENIR" || !!fechaPromesa) && !guardando;

  const guardar = async () => {
    if (!puedeGuardar) return;
    setGuardando(true);
    try {
      const fila = await registrarContacto({
        polizaId: poliza.id,
        resultado,
        nota,
        fechaPromesa,
        oficinaId: poliza.oficina_id ?? usuario?.oficinas?.id ?? null,
        usuarioId: usuario?.id,
      });
      onGuardado(fila);
    } catch (e) {
      setGuardando(false);
      Swal.fire({
        icon: "error",
        title: "No se pudo guardar",
        text: e.message,
        confirmButtonColor: "#13193a",
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-start overflow-y-auto justify-center bg-black/40 p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl shadow-xl mt-auto sm:my-auto">
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-gray-100">
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#13193a] truncate">{nombreCliente(poliza)}</p>
            <p className="text-[11px] text-gray-400 truncate">
              {poliza.constancia || poliza.numero_poliza} · {vehiculoTexto(poliza) || "—"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl hover:bg-gray-100 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4 text-gray-500" />
          </button>
        </div>

        <div className="px-5 py-4 flex flex-col gap-4">
          <div>
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-2">
              ¿Qué pasó con el cliente?
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {RESULTADOS_CONTACTO.map((r) => (
                <button
                  key={r.k}
                  type="button"
                  onClick={() => setResultado(r.k)}
                  className={`text-left text-xs font-semibold px-3 py-2.5 rounded-xl border transition-all ${
                    resultado === r.k
                      ? "border-[#13193a] bg-[#13193a] text-white"
                      : "border-gray-200 text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {resultado === "PROMETIO_VENIR" && (
            <div>
              <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
                ¿Qué día viene?
              </label>
              <input
                type="date"
                value={fechaPromesa}
                min={fechaLocalISO(new Date())}
                onChange={(e) => setFechaPromesa(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#13193a]/15 focus:border-[#13193a]"
              />
            </div>
          )}

          <div>
            <label className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide">
              Nota (opcional)
            </label>
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              maxLength={300}
              placeholder={
                resultado === "OTRA_ASEGURADORA"
                  ? "¿Con cuál y por cuánto? Sirve para comparar precios."
                  : "Algo que deba saber quien le dé seguimiento…"
              }
              className="mt-1 w-full px-3 py-2 rounded-xl border border-gray-200 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-[#13193a]/15 focus:border-[#13193a]"
            />
          </div>
        </div>

        <div className="flex gap-2 px-5 pb-5">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={!puedeGuardar}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#13193a] text-white text-sm font-semibold hover:bg-[#1e2a50] disabled:opacity-40"
          >
            {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Página ──────────────────────────────────────────────────────────────────
export default function SeguimientoRenovaciones({ usuario }) {
  const navigate = useNavigate();
  const oficinaId = usuario?.oficinas?.id ?? null;
  const oficinaNombre = usuario?.oficinas?.nombre ?? null;

  const [cargando, setCargando] = useState(true);
  const [polizas, setPolizas] = useState([]);
  const [contactos, setContactos] = useState(new Map());
  const [tab, setTab] = useState("porVencer");
  const [busqueda, setBusqueda] = useState("");
  const [busquedaFiltro, setBusquedaFiltro] = useState("");
  const [verDescartadas, setVerDescartadas] = useState(false);
  const [modalPoliza, setModalPoliza] = useState(null);

  useEffect(() => {
    let cancelado = false;
    cargarPendientes(oficinaId)
      .then(({ pendientes, ultimos }) => {
        if (cancelado) return;
        setPolizas(pendientes);
        setContactos(ultimos);
      })
      .catch((e) => console.error("Error cargando renovaciones:", e.message))
      .finally(() => { if (!cancelado) setCargando(false); });
    return () => { cancelado = true; };
  }, [oficinaId]);

  useEffect(() => {
    const t = setTimeout(() => setBusquedaFiltro(busqueda), 300);
    return () => clearTimeout(t);
  }, [busqueda]);

  // Un cliente "descartado" ya dijo que no (otra aseguradora, vendió, no le
  // interesa). Se oculta para que la lista sea solo de a quién sí hay que
  // buscar, pero se puede volver a mostrar.
  const esDescartada = useCallback(
    (p) => !!RESULTADO_POR_CLAVE[contactos.get(p.id)?.resultado]?.cierra,
    [contactos],
  );

  const porVencer = useMemo(
    () => polizas.filter((p) => p.dias >= 0).sort((a, b) => a.dias - b.dias),
    [polizas],
  );
  const vencidas = useMemo(
    () => polizas.filter((p) => p.dias < 0).sort((a, b) => b.dias - a.dias),
    [polizas],
  );

  const lista = useMemo(() => {
    const base = tab === "porVencer" ? porVencer : vencidas;
    const b = busquedaFiltro.trim().toLowerCase();
    return base.filter((p) => {
      if (!verDescartadas && esDescartada(p)) return false;
      if (!b) return true;
      const txt = `${p.constancia || p.numero_poliza} ${nombreCliente(p)} ${p.clientes?.telefono || ""} ${p.placas || ""} ${vehiculoTexto(p)}`.toLowerCase();
      return txt.includes(b);
    });
  }, [tab, porVencer, vencidas, busquedaFiltro, verDescartadas, esDescartada]);

  const { paginated, page, setPage, totalPages, total } = usePagination(lista);

  const hoyISO = fechaLocalISO(new Date());
  const kpis = {
    en7: porVencer.filter((p) => p.dias <= 7 && !esDescartada(p)).length,
    en30: porVencer.filter((p) => !esDescartada(p)).length,
    vencidas: vencidas.filter((p) => !esDescartada(p)).length,
    sinContactar: polizas.filter((p) => !contactos.has(p.id)).length,
    prometieron: polizas.filter((p) => {
      const c = contactos.get(p.id);
      return c?.resultado === "PROMETIO_VENIR" && (c.fecha_promesa ?? "") >= hoyISO;
    }).length,
  };

  const onGuardado = (fila) => {
    setContactos((m) => new Map(m).set(fila.poliza_id, fila));
    setModalPoliza(null);
  };

  const irARenovar = (p) =>
    navigate("/aura/polizas", { state: { buscar: p.constancia || p.numero_poliza } });

  const tabCls = (activo) =>
    `px-4 py-2 rounded-xl text-xs font-semibold transition-all ${
      activo ? "bg-[#13193a] text-white" : "text-gray-500 hover:bg-gray-100"
    }`;

  return (
    <div className="h-full flex flex-col p-4 md:p-6 bg-gray-50 gap-4 md:gap-5 overflow-y-auto md:overflow-hidden">
      {/* Encabezado */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="w-10 h-10 rounded-xl bg-[#13193a] flex items-center justify-center shrink-0">
          <RefreshCw className="w-5 h-5 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-bold text-[#13193a]">Seguimiento de renovaciones</h1>
          <p className="text-gray-400 text-xs md:text-sm mt-0.5 truncate">
            Clientes a los que hay que contactar para renovar
            {oficinaNombre ? ` — ${oficinaNombre}` : ""}
          </p>
        </div>
      </div>

      {/* Métricas */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 shrink-0">
        {[
          { label: "Vencen en 7 días", value: kpis.en7, Icon: AlertTriangle, num: "text-red-500", ico: "text-red-400", go: "porVencer" },
          { label: "Vencen en 30 días", value: kpis.en30, Icon: Clock, num: "text-amber-500", ico: "text-amber-400", go: "porVencer" },
          { label: "Vencidas sin renovar", value: kpis.vencidas, Icon: RefreshCw, num: "text-[#13193a]", ico: "text-[#13193a]/50", go: "vencidas" },
          { label: "Sin contactar", value: kpis.sinContactar, Icon: PhoneOff, num: "text-gray-600", ico: "text-gray-400", go: null },
          { label: "Prometieron venir", value: kpis.prometieron, Icon: CalendarCheck, num: "text-blue-600", ico: "text-blue-400", go: null },
        ].map((m) => (
          <button
            key={m.label}
            onClick={() => m.go && setTab(m.go)}
            className="bg-white border border-gray-100 rounded-2xl p-3 md:p-4 text-left hover:shadow-sm transition-all"
          >
            <div className="flex items-start justify-between mb-1">
              <p className={`text-xl md:text-2xl font-bold tabular-nums ${m.num}`}>
                {cargando ? "—" : m.value}
              </p>
              <m.Icon className={`w-5 h-5 ${m.ico} mt-0.5 shrink-0`} />
            </div>
            <p className={`text-[11px] md:text-xs font-semibold ${m.num}`}>{m.label}</p>
          </button>
        ))}
      </div>

      <div className="md:flex-1 md:min-h-0 flex flex-col bg-white rounded-2xl border border-gray-100 shadow-sm md:overflow-hidden">
        {/* Pestañas + filtros */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-5 py-3 border-b border-gray-100">
          <div className="flex gap-1 bg-gray-50 p-1 rounded-2xl">
            <button className={tabCls(tab === "porVencer")} onClick={() => { setTab("porVencer"); setPage(1); }}>
              Por vencer ({porVencer.length})
            </button>
            <button className={tabCls(tab === "vencidas")} onClick={() => { setTab("vencidas"); setPage(1); }}>
              Vencidas sin renovar ({vencidas.length})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Cliente, teléfono, placas..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-gray-200 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#13193a]/15 focus:border-[#13193a] w-full sm:w-56 bg-white"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-gray-500 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={verDescartadas}
                onChange={(e) => setVerDescartadas(e.target.checked)}
                className="accent-[#13193a]"
              />
              Ver descartados
            </label>
          </div>
        </div>

        {cargando ? (
          <div className="flex items-center justify-center py-16 gap-3 text-gray-400">
            <Loader2 className="animate-spin w-5 h-5" />
            <span className="text-sm">Cargando…</span>
          </div>
        ) : lista.length === 0 ? (
          <p className="text-center py-12 text-sm text-gray-400 px-4">
            {tab === "porVencer"
              ? "No hay pólizas por vencer en los próximos 30 días sin renovar."
              : "No hay pólizas vencidas pendientes de renovar."}
          </p>
        ) : (
          <>
            {/* Móvil: tarjetas */}
            <div className="md:hidden divide-y divide-gray-50">
              {paginated.map((p) => (
                <div key={p.id} className="px-4 py-3 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#13193a] truncate">{nombreCliente(p)}</p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {vehiculoTexto(p) || "—"}{p.placas ? ` · ${p.placas}` : ""}
                      </p>
                      <p className="text-[10px] font-mono text-gray-400">{p.constancia || p.numero_poliza}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <DiasChip dias={p.dias} />
                      <p className="text-[10px] text-gray-400 mt-0.5">{fmtFecha(p.fecha_fin)}</p>
                    </div>
                  </div>
                  <UltimoContacto contacto={contactos.get(p.id)} />
                  <div className="flex items-center gap-2 flex-wrap">
                    <BotonesContacto poliza={p} />
                    <button
                      onClick={() => setModalPoliza(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#13193a]/20 text-[#13193a] text-xs font-semibold"
                    >
                      <ClipboardEdit className="w-3.5 h-3.5" />
                      Registrar
                    </button>
                    <button
                      onClick={() => irARenovar(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 text-emerald-700 text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Renovar
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Escritorio: tabla */}
            <div className="hidden md:block flex-1 min-h-0 overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100">
                    {["Cliente", "Vehículo", "Póliza", "Vence", "Último contacto", "Acciones"].map((h) => (
                      <th key={h} className="sticky top-0 z-10 bg-gray-50 text-left text-[11px] font-semibold text-gray-400 uppercase tracking-wide px-3 py-2 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {paginated.map((p) => (
                    <tr key={p.id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="px-3 py-2 text-xs max-w-[12rem]">
                        <div className="font-semibold text-gray-700 truncate">{nombreCliente(p)}</div>
                        <div className="text-gray-400 text-[11px] font-mono truncate">{p.clientes?.telefono || "Sin teléfono"}</div>
                      </td>
                      <td className="px-3 py-2 text-xs max-w-[12rem]">
                        <div className="text-gray-700 truncate">{vehiculoTexto(p) || "—"}</div>
                        <div className="text-gray-400 text-[11px] font-mono truncate">{p.placas || "—"}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs font-bold text-[#13193a] whitespace-nowrap">
                        {p.constancia || p.numero_poliza}
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">
                        <div className="text-gray-600">{fmtFecha(p.fecha_fin)}</div>
                        <DiasChip dias={p.dias} />
                      </td>
                      <td className="px-3 py-2 max-w-[14rem]">
                        <UltimoContacto contacto={contactos.get(p.id)} />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <BotonesContacto poliza={p} compacto />
                          <button
                            onClick={() => setModalPoliza(p)}
                            title="Registrar contacto"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#13193a]/20 text-[#13193a] text-xs font-semibold hover:bg-[#13193a]/5 whitespace-nowrap"
                          >
                            <ClipboardEdit className="w-3.5 h-3.5" />
                            Registrar
                          </button>
                          <button
                            onClick={() => irARenovar(p)}
                            title="Ir a Pólizas para renovar"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-emerald-200 text-emerald-700 text-xs font-semibold hover:bg-emerald-50 whitespace-nowrap"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Renovar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <Paginator page={page} totalPages={totalPages} total={total} pageSize={10} onPage={setPage} />
      </div>

      {modalPoliza && (
        <ModalContacto
          poliza={modalPoliza}
          usuario={usuario}
          onClose={() => setModalPoliza(null)}
          onGuardado={onGuardado}
        />
      )}
    </div>
  );
}
