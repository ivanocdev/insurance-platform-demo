import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { supabase } from "../../supabaseClient";
import { fetchOficinas } from "../../services/oficinasCorte";
import CorteOperador from "./CorteOperador";

// /corte/ver?oficina=ID&fecha=YYYY-MM-DD — administración / analista ven el
// corte de una oficina exactamente como lo ve su encargada (tabla completa
// con sus dos pestañas, resumen, entrega de efectivo y comprobante), sin
// ninguna acción. Se abre desde Revisión de corte ("Ver corte completo").
export default function CorteVistaAdmin() {
  const [searchParams] = useSearchParams();
  const oficinaId = Number(searchParams.get("oficina")) || null;
  const fecha = searchParams.get("fecha") || "";
  const [usuarioOficina, setUsuarioOficina] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  useEffect(() => {
    let activo = true;
    (async () => {
      try {
        const [oficinas, { data: encargadas, error }] = await Promise.all([
          fetchOficinas(),
          supabase
            .from("usuarios")
            .select("nombre, apellido")
            .eq("oficina_id", oficinaId)
            .eq("encargado_oficina", true)
            .limit(1),
        ]);
        if (error) throw error;
        const oficina = oficinas.find((o) => o.id === oficinaId);
        if (!oficina) throw new Error("No se encontró la oficina.");
        if (!activo) return;
        // "Usuario" de la oficina: CorteOperador filtra todo por oficina_id.
        setUsuarioOficina({
          id: null,
          nombre: encargadas?.[0]?.nombre ?? "—",
          oficina_id: oficina.id,
          oficinas: oficina,
        });
      } catch (e) {
        if (activo) setErrorMsg(e.message);
      }
    })();
    return () => {
      activo = false;
    };
  }, [oficinaId]);

  const volver = `/corte/analista?oficina=${oficinaId ?? ""}${fecha ? `&fecha=${fecha}` : ""}`;

  return (
    <div className="min-h-full bg-gray-50">
      <div className="px-6 pt-5">
        <Link
          to={volver}
          className="inline-flex items-center gap-1 text-sm font-semibold text-[#1447e6] hover:underline"
        >
          <ChevronLeft className="w-4 h-4" />
          Volver a Revisión de corte
        </Link>
      </div>
      {errorMsg ? (
        <div className="m-6 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      ) : usuarioOficina ? (
        <CorteOperador
          key={`${oficinaId}-${fecha}`}
          usuario={usuarioOficina}
          soloLectura
          vistaAdmin
        />
      ) : (
        <div className="p-6 text-sm text-gray-400">Cargando…</div>
      )}
    </div>
  );
}
