// Piezas compartidas del seguimiento de renovaciones (panel del analista y
// vista de la operadora): botones de WhatsApp / llamada y la etiqueta del
// último contacto registrado.
import { MessageCircle, Phone } from "lucide-react";
import {
  RESULTADO_POR_CLAVE,
  TONO_CLS,
  linkWhatsApp,
  linkLlamada,
  mensajeRenovacion,
  fmtFechaCorta,
} from "../../services/renovaciones";

export function BotonesContacto({ poliza, compacto = false }) {
  const tel = poliza.clientes?.telefono;
  const wa = linkWhatsApp(tel, mensajeRenovacion(poliza));
  const llamar = linkLlamada(tel);
  const base =
    "inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all";
  const tam = compacto ? "w-8 h-8" : "px-3 py-1.5";

  if (!wa && !llamar) {
    return <span className="text-[11px] text-gray-300">Sin teléfono</span>;
  }

  return (
    <div className="flex items-center gap-1.5">
      {wa && (
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          title="Enviar WhatsApp"
          className={`${base} ${tam} bg-emerald-500 text-white hover:bg-emerald-600 shadow-sm shadow-emerald-500/20`}
        >
          <MessageCircle className="w-3.5 h-3.5" />
          {!compacto && "WhatsApp"}
        </a>
      )}
      {llamar && (
        <a
          href={llamar}
          title="Llamar"
          className={`${base} ${tam} border border-gray-200 text-gray-600 hover:bg-gray-50`}
        >
          <Phone className="w-3.5 h-3.5" />
          {!compacto && "Llamar"}
        </a>
      )}
    </div>
  );
}

export function UltimoContacto({ contacto }) {
  if (!contacto) {
    return <span className="text-[11px] text-gray-300">Sin contactar</span>;
  }
  const r = RESULTADO_POR_CLAVE[contacto.resultado];
  return (
    <div className="min-w-0">
      <span
        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${TONO_CLS[r?.tono ?? "gris"]}`}
      >
        {r?.label ?? contacto.resultado}
      </span>
      <p className="text-[10px] text-gray-400 mt-0.5 truncate">
        {fmtFechaCorta(contacto.created_at)}
        {contacto.fecha_promesa ? ` · viene el ${fmtFechaCorta(contacto.fecha_promesa)}` : ""}
        {contacto.nota ? ` · ${contacto.nota}` : ""}
      </p>
    </div>
  );
}
