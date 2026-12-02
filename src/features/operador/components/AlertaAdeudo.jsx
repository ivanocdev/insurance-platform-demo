// Aviso del cotizador cuando el asegurado o el vehículo deben cuotas de
// pólizas anteriores. Bloquea hasta que Administración libere la emisión.
import { AlertOctagon, CheckCircle2, Clock, Loader2, RefreshCw } from "lucide-react";
import { fmtMoneda, totalAdeudo } from "../../../services/adeudos";

const COINCIDE = {
  AMBOS: "mismo asegurado y vehículo",
  SERIE: "mismo vehículo (No. de serie)",
  ASEGURADO: "mismo asegurado",
};

function fmtFecha(str) {
  if (!str) return "—";
  return new Date(str + "T12:00:00").toLocaleDateString("es-MX", {
    day: "2-digit", month: "short", year: "numeric",
  });
}

export default function AlertaAdeudo({ adeudos, liberacion, solicitando, revisando, onSolicitar, onRevisar }) {
  if (!adeudos?.length) return null;

  if (liberacion?.estatus === "LIBERADA") {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-start gap-3">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="text-xs text-emerald-800">
          <p className="font-bold">Administración liberó esta emisión</p>
          <p className="mt-0.5">
            El cliente debe {fmtMoneda(totalAdeudo(adeudos))} de pólizas anteriores, pero se autorizó
            emitir <b>una</b> póliza.
            {liberacion.nota_resolucion ? ` Nota: ${liberacion.nota_resolucion}` : ""}
          </p>
        </div>
      </div>
    );
  }

  const pendiente = liberacion?.estatus === "SOLICITADA";

  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
      <div className="flex items-start gap-3">
        <AlertOctagon className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-red-800">
            Debe {fmtMoneda(totalAdeudo(adeudos))} de pólizas anteriores
          </p>
          <p className="text-xs text-red-700 mt-0.5">
            No se puede emitir hasta que pague o Administración libere esta póliza.
          </p>

          <div className="mt-2 divide-y divide-red-100 rounded-xl bg-white/70 border border-red-100">
            {adeudos.map((a) => (
              <div key={a.poliza_id} className="px-3 py-2 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-mono font-bold text-[#13193a] truncate">{a.constancia}</p>
                  <p className="text-gray-500 truncate">
                    {a.cliente_nombre || "—"} · {COINCIDE[a.coincide] ?? a.coincide}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-red-700 tabular-nums">{fmtMoneda(a.monto_adeudo)}</p>
                  <p className="text-[10px] text-gray-400">
                    {a.cuotas_vencidas} {a.cuotas_vencidas === 1 ? "cuota" : "cuotas"} · desde {fmtFecha(a.primera_cuota_vencida)}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {pendiente ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-100 px-3 py-1.5 rounded-xl">
                <Clock className="w-3.5 h-3.5" />
                Liberación solicitada — esperando a Administración
              </span>
            ) : (
              <button
                type="button"
                onClick={onSolicitar}
                disabled={solicitando}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 px-3 py-1.5 rounded-xl disabled:opacity-50"
              >
                {solicitando && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Solicitar liberación a Administración
              </button>
            )}
            <button
              type="button"
              onClick={onRevisar}
              disabled={revisando}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 border border-red-200 bg-white px-3 py-1.5 rounded-xl hover:bg-red-50 disabled:opacity-50"
            >
              {revisando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Volver a revisar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
