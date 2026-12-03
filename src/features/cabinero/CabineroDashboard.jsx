import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { STATUS_CLS } from "./constants/estilos";
import { fetchSiniestros, horasHastaArribo, fmtHoras } from "../../services/siniestros";

const HOY = new Date().toLocaleDateString("es-MX", {
  weekday: "long", day: "2-digit", month: "long", year: "numeric",
});

const DIA_MS = 86400000;
const COLORES_TIPO = ["#13193a", "#3b82f6", "#d97706", "#059669", "#94a3b8"];

const claveDia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const haceDias = (iso, dias) => iso && Date.now() - new Date(iso).getTime() <= dias * DIA_MS;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function resumir(siniestros) {
  const hoy = claveDia(new Date());
  const ayer = claveDia(new Date(Date.now() - DIA_MS));
  const delDia = (s, clave) => s.reportadoFecha && claveDia(new Date(s.reportadoFecha)) === clave;
  const abiertos = siniestros.filter((s) => s.estatus !== "Cerrado");
  const recientes30 = siniestros.filter((s) => haceDias(s.reportadoFecha, 30));

  // Tiempo de arribo por ajustador (reporte → arribo confirmado), 30 días.
  const porAjustador = new Map();
  for (const s of recientes30) {
    const h = horasHastaArribo(s);
    if (h == null || !s.ajustador) continue;
    const a = porAjustador.get(s.ajustador) ?? { ajustador: s.ajustador, horas: 0, casos: 0 };
    a.horas += h;
    a.casos += 1;
    porAjustador.set(s.ajustador, a);
  }
  const tiempos = [...porAjustador.values()]
    .map((a) => ({ ...a, promedio: a.horas / a.casos }))
    .sort((a, b) => a.promedio - b.promedio);
  const maxPromedio = Math.max(...tiempos.map((t) => t.promedio), 1);

  // Tipos de siniestro, 90 días (los 4 más frecuentes + "Otros").
  const conteo = new Map();
  const recientes90 = siniestros.filter((s) => haceDias(s.reportadoFecha, 90));
  for (const s of recientes90) conteo.set(s.tipo, (conteo.get(s.tipo) ?? 0) + 1);
  const ordenados = [...conteo.entries()].sort((a, b) => b[1] - a[1]);
  const tipos = ordenados.slice(0, 4).map(([tipo, n]) => ({ tipo, n }));
  const otros = ordenados.slice(4).reduce((acc, [, n]) => acc + n, 0);
  if (otros) tipos.push({ tipo: "Otros", n: otros });

  return {
    hoy: siniestros.filter((s) => delDia(s, hoy)).length,
    ayer: siniestros.filter((s) => delDia(s, ayer)).length,
    sinAsignar: abiertos.filter((s) => !s.ajustadorId).length,
    enCurso: abiertos.filter((s) => s.ajustadorId).length,
    enCampo: abiertos.filter((s) => s.estatus === "En proceso").length,
    cerrados30: recientes30.filter((s) => s.estatus === "Cerrado").length,
    tiempos: tiempos.map((t) => ({ ...t, pct: Math.round((t.promedio / maxPromedio) * 100) })),
    tipos: tipos.map((t) => ({ ...t, pct: Math.round((t.n / Math.max(...tipos.map((x) => x.n), 1)) * 100) })),
    ultimos: siniestros.slice(0, 6),
  };
}

function fechaCorta(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-MX", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

export function CabineroDashboard({ usuario }) {
  const navigate = useNavigate();
  const h        = new Date().getHours();
  const saludo   = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";

  const [siniestros, setSiniestros] = useState([]);
  const [cargando,   setCargando]   = useState(true);
  const [error,      setError]      = useState(null);

  useEffect(() => {
    let vivo = true;
    fetchSiniestros()
      .then((data) => { if (vivo) setSiniestros(data); })
      .catch((e) => { if (vivo) setError(e.message); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, []);

  const r = useMemo(() => resumir(siniestros), [siniestros]);
  const irALista = () => navigate("/aura/siniestros");
  const valor = (n) => (cargando ? "—" : n);

  const diferenciaAyer = r.hoy - r.ayer;
  const kpis = [
    {
      label: "Reportados hoy",
      value: r.hoy,
      sub: diferenciaAyer === 0 ? "Igual que ayer" : `${diferenciaAyer > 0 ? "+" : ""}${diferenciaAyer} vs ayer`,
    },
    { label: "Sin asignar", value: r.sinAsignar, sub: "Requieren ajustador", alerta: r.sinAsignar > 0 },
    { label: "En atención", value: r.enCurso, sub: `${r.enCampo} con ajustador en sitio` },
    { label: "Cerrados", value: r.cerrados30, sub: "Últimos 30 días" },
  ];

  return (
    <div className="h-full overflow-y-auto bg-[#f7f8fa]">
      <div className="max-w-7xl mx-auto p-6 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="text-xs text-gray-400 first-letter:uppercase">{HOY}</p>
            <h1 className="text-2xl font-bold text-[#13193a] mt-0.5">
              {saludo},{" "}
              <span className="font-light">{usuario?.nombre ?? "Cabinero"}</span>
            </h1>
            <p className="text-xs text-gray-400 mt-0.5">Cabina de siniestros</p>
          </div>
          <button
            onClick={() => navigate("/aura/siniestros/nuevo")}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#13193a] text-white text-sm font-semibold hover:bg-[#1e2a50] transition-all shadow-sm shadow-[#13193a]/20"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15"/>
            </svg>
            Reportar siniestro
          </button>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
            No se pudieron cargar los siniestros: {error}
          </div>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map((k) => (
            <button
              key={k.label}
              onClick={irALista}
              className="bg-white rounded-2xl border border-gray-100 p-4 text-left transition-all hover:border-gray-200 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13193a]/20"
            >
              <p className={`text-3xl font-black tabular-nums ${k.alerta ? "text-red-600" : "text-[#13193a]"}`}>
                {valor(k.value)}
              </p>
              <p className="text-xs font-semibold text-gray-600 mt-1">{k.label}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{cargando ? "Cargando…" : k.sub}</p>
            </button>
          ))}
        </div>

        {/* Últimos reportes */}
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-50">
            <p className="text-sm font-bold text-[#13193a]">Últimos reportes</p>
            <button onClick={irALista} className="text-xs text-blue-500 font-semibold hover:underline">
              Ver todos →
            </button>
          </div>
          {/* Móvil: tarjetas apiladas en lugar de tabla con scroll lateral */}
          <ul className="md:hidden divide-y divide-gray-50">
            {cargando ? (
              <li className="text-center py-10 text-xs text-gray-400">Cargando siniestros…</li>
            ) : r.ultimos.length === 0 ? (
              <li className="text-center py-10 text-xs text-gray-400">Todavía no hay siniestros reportados.</li>
            ) : r.ultimos.map((s) => (
              <li key={s.id}>
                <button
                  onClick={irALista}
                  className={`w-full text-left px-5 py-3.5 flex items-start gap-3 hover:bg-gray-50/60 ${!s.ajustadorId && s.estatus !== "Cerrado" ? "bg-red-50/20" : ""}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#13193a]">{s.folio}</span>
                      <span className={`inline-flex text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${STATUS_CLS[s.estatus] ?? "bg-gray-100 text-gray-600"}`}>
                        {s.estatus}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-700 mt-1 truncate">{s.asegurado}</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      {s.tipo} · {fechaCorta(s.reportadoFecha)} ·{" "}
                      {s.ajustador ? s.ajustador : <span className="text-red-500 font-semibold">Sin asignar</span>}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50/60 border-b border-gray-100">
                  {["Folio", "Asegurado", "Tipo", "Reportado", "Ajustador", "Estatus", ""].map((col) => (
                    <th key={col} className="text-left text-[11px] font-semibold text-gray-400 uppercase tracking-wide px-5 py-2.5 whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {cargando ? (
                  <tr><td colSpan={7} className="text-center py-10 text-xs text-gray-400">Cargando siniestros…</td></tr>
                ) : r.ultimos.length === 0 ? (
                  <tr><td colSpan={7} className="text-center py-10 text-xs text-gray-400">Todavía no hay siniestros reportados.</td></tr>
                ) : r.ultimos.map((s) => (
                  <tr
                    key={s.id}
                    onClick={irALista}
                    className={`cursor-pointer hover:bg-gray-50/60 transition-colors ${!s.ajustadorId && s.estatus !== "Cerrado" ? "bg-red-50/20" : ""}`}
                  >
                    <td className="px-5 py-3 font-mono text-xs font-bold text-[#13193a] whitespace-nowrap">{s.folio}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-gray-700 whitespace-nowrap">{s.asegurado}</td>
                    <td className="px-5 py-3 text-xs text-gray-500 whitespace-nowrap">{s.tipo}</td>
                    <td className="px-5 py-3 text-xs text-gray-500 whitespace-nowrap">{fechaCorta(s.reportadoFecha)}</td>
                    <td className="px-5 py-3 text-xs whitespace-nowrap">
                      {s.ajustador ? (
                        <span className="text-gray-700 font-medium">{s.ajustador}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-red-500 font-bold text-[11px]">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                          Sin asignar
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`inline-flex text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${STATUS_CLS[s.estatus] ?? "bg-gray-100 text-gray-600"}`}>
                        {s.estatus}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <svg className="w-4 h-4 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5"/>
                      </svg>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tiempos + Tipos */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <p className="text-sm font-bold text-[#13193a]">Tiempo promedio de arribo</p>
            <p className="text-[11px] text-gray-400 mt-0.5 mb-4">Del reporte a la llegada del ajustador · últimos 30 días</p>
            {r.tiempos.length === 0 ? (
              <p className="text-xs text-gray-400 py-4">{cargando ? "Cargando…" : "Sin arribos registrados en este periodo."}</p>
            ) : (
              <div className="space-y-3">
                {r.tiempos.map((a) => (
                  <div key={a.ajustador}>
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-xs font-semibold text-gray-700">{a.ajustador}</p>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-400">{plural(a.casos, "caso", "casos")}</span>
                        <span className="text-xs font-bold text-[#13193a] tabular-nums">{fmtHoras(a.promedio)}</span>
                      </div>
                    </div>
                    <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full bg-[#13193a] transition-all duration-700" style={{ width: `${a.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-gray-100 p-5">
            <p className="text-sm font-bold text-[#13193a]">Tipos de siniestro</p>
            <p className="text-[11px] text-gray-400 mt-0.5 mb-4">Últimos 90 días</p>
            {r.tipos.length === 0 ? (
              <p className="text-xs text-gray-400 py-4">{cargando ? "Cargando…" : "Sin siniestros en este periodo."}</p>
            ) : (
              <div className="space-y-2.5">
                {r.tipos.map((t, i) => (
                  <div key={t.tipo} className="flex items-center gap-3">
                    <div className="w-2 h-2 rounded-full shrink-0" style={{ background: COLORES_TIPO[i] }} />
                    <p className="text-xs text-gray-700 flex-1">{t.tipo}</p>
                    <div className="w-24 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${t.pct}%`, background: COLORES_TIPO[i] }} />
                    </div>
                    <span className="text-[11px] font-bold text-[#13193a] w-5 text-right tabular-nums">{t.n}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default CabineroDashboard;
