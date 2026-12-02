// ============================================================
// src/features/corte/CompletarPolizaModal.jsx
// Modal reutilizable para completar TODOS los datos de una póliza del
// corte — usado desde /corte y /polizas, ya que ambas páginas leen y
// editan la misma tabla (polizas_amparo). No importa si la póliza vino
// de AURA o se capturó a mano: el criterio de "completado" es el mismo
// para todas — ver evaluarCompletado().
// ============================================================
import { useState, useEffect } from "react";
import Swal from "sweetalert2";
import {
  Paperclip,
  Lock,
  FileSignature,
  FileText,
  ChevronLeft,
  ChevronRight,
  X,
} from "lucide-react";
import { supabase } from "../../supabaseClient";
import {
  subirComprobante,
  verComprobante,
  MAX_COMPROBANTE_BYTES,
} from "../../services/comprobantesPago";
import {
  subirDocumento,
  verDocumento,
  getDocumentoSignedUrl,
  MAX_DOCUMENTO_BYTES,
} from "../../services/documentacionPoliza";
import { obtenerPrimaAura } from "../../services/primaAura";
import { fetchCoberturasActivas } from "../../services/coberturas";
import { fetchVendedores } from "../../services/vendedores";
import SelectTypeahead from "../../components/SelectTypeahead";
import { hoyISO } from "../../utils/fecha";
import { TIPOS_VEHICULO } from "../amparo/comisionesCalculo";
import { COBERTURAS_OTROS_RAMOS, esOtrosRamos } from "../amparo/ramos";

const n = (v) => parseFloat(v) || 0;

const COBERTURA_OPT = ["AMPLIA", "LIMITADA", "BÁSICA", "OBLIGATORIO", "OTRA"];
const FORMA_PAGO_OPT = [
  "CONTADO",
  "4 PARCIALES",
  "TRIMESTRAL",
  "CUATRIMESTRAL",
  "SEMESTRAL",
  "MENSUAL",
];
// En registro parcial también aplica CONTADO: pago único ("1 de 1") de una
// póliza que nunca quedó registrada. El filtro de abajo (por DIVISOR_PAGO)
// ya evita ofrecerlo cuando num_cuota_pago es 2 o más, donde no tendría
// sentido (no existe "cuota 2" de un pago de una sola exhibición).
const FORMA_PAGO_OPT_PARCIAL = FORMA_PAGO_OPT;
// Mismo mapeo que usa el trigger de BD — para no dejar elegir una forma de
// pago cuya cantidad de parcialidades sea menor a la cuota que ya se
// registró (ej. no tiene sentido pasar a SEMESTRAL si esto es la cuota 5).
const DIVISOR_PAGO = {
  CONTADO: 1,
  MENSUAL: 12,
  SEMESTRAL: 2,
  TRIMESTRAL: 4,
  CUATRIMESTRAL: 3,
  "4 PARCIALES": 4,
};
// Catálogo único de "Tipo de vehículo" — define el % de comisión de las
// aseguradoras externas (ver comisionesCalculo.js).
const TIPO_OPT = TIPOS_VEHICULO;

// Coberturas "amplia"/"limitada" exigen foto del vehículo además de la
// identificación.
const esAmpliaOLimitada = (cobertura) =>
  /AMPLIA|LIMITADA/i.test(cobertura || "");

const VACIO = {
  // Solo se editan cuando se abre en modo "editar" (soloEditar=true) — ver
  // más abajo. Se cargan siempre para no perder el dato al guardar aunque
  // el modal se haya abierto en modo "completar".
  aseguradora: "",
  numero_poliza: "",
  ramo: "AUTOS",
  tipo_persona: "FISICA",
  fecha_emision: "",
  vigencia_inicio: "",
  asegurado_nombre_pila: "",
  asegurado_apellido_paterno: "",
  asegurado_apellido_materno: "",
  tipo: "",
  uso: "",
  servicio: "",
  fecha_corte: "",
  folio: "",
  cobertura: "",
  forma_pago: "",
  vigencia_fin: "",
  placas: "",
  num_serie: "",
  vendedor_id: "",
  vendedor_nombre: "",
  telefono: "",
  prima_anual: "",
  prima_neta: "",
  prima_primer_pago: "",
  prima_primer_pago_neta: "",
  pol_pend_pago: "",
  efectivo: "",
  cheque: "",
  tdc: "",
  autorizacion: "",
  fotos_path: [],
  factura_path: null,
  t_circ_path: null,
  identif_path: null,
  identif_reverso_path: null,
  pol_ant_path: null,
  otro_path: null,
  otro_nota: "",
  acta_constitutiva_path: null,
  poderes_path: null,
  comprobante_domicilio_path: null,
  constancia_fiscal_path: null,
  fotos_verificado: false,
  fotos_verificado_nota: "",
  observaciones: "",
  comprobante_tdc_path: null,
  comprobante_cheque_path: null,
  endoso_path: null,
  endoso_nota: "",
};

// El vehículo se puede "verificar" sin necesidad de subir la foto (ej. ya
// se verificó en persona, o no fue posible tomarla) — cuenta como
// equivalente a tener fotos_path para efectos de completitud, siempre que
// venga acompañado de una nota explicando cómo/dónde se verificó.
// fotos_path es un arreglo (se pueden subir varias fotos apiladas) — el
// `Array.isArray` es solo defensivo por si algún registro viejo todavía
// trae el string suelto de antes de la migración a fotos_url text[].
const fotosOk = (f) =>
  (Array.isArray(f.fotos_path) ? f.fotos_path.length > 0 : !!f.fotos_path) ||
  (f.fotos_verificado &&
    !!(f.fotos_verificado_nota && f.fotos_verificado_nota.trim()));

const inpModal =
  "w-full px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-[#1447e6]/15 focus:border-[#1447e6] transition-all";
const lblModal =
  "block text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5";

// Reglas de "completado" — compartidas entre este modal y el formulario
// "Nueva póliza" de /polizas, para que ambas vías (AURA o captura manual)
// apliquen exactamente el mismo criterio. Una póliza se considera completa
// cuando tiene TODOS los datos que se muestran en la tabla "Pólizas del
// día", salvo los que legítimamente pueden quedar vacíos:
//   - Folio, Cobertura, Vigencia fin, Placas: siempre requeridos.
//   - Prima T. Anual, Prima Neta Anual, Prima T. 1er Pago, Prima N. 1er
//     Pago: siempre > 0.
//   - Al menos una forma de pago (efectivo/cheque/tdc/pól. pend. pago) con
//     monto > 0 — pól. pend. pago SÍ cuenta como forma de pago: significa
//     que la venta quedó registrada con un saldo pendiente en lugar de un
//     cobro inmediato, pero ya es una respuesta completa, no un dato
//     faltante.
//   - Identificación: siempre obligatoria. Además, mínimo uno de
//     {Fotos, Factura, T. Circulación, Póliza anterior, Otro} — "Otro" sí
//     cuenta para este mínimo: es el cajón para cuando el documento que se
//     tiene no encaja en ninguna categoría de arriba, así que debe ser
//     una respuesta válida igual que las demás. Si la cobertura es Amplia
//     o Limitada, Fotos deja de ser opcional dentro de ese grupo: se
//     vuelve obligatoria aparte, y el mínimo se exige sobre
//     {Factura, T. Circulación, Póliza anterior, Otro}.
//   - Autorización solo si se pagó con T. Crédito/Déb.
//   - Comprobante adjunto para cada forma de pago que sí se usó.
//   - Vendedor, Teléfono y Observaciones quedan opcionales a propósito:
//     no toda venta tiene vendedor y no siempre se consigue el teléfono —
//     un vacío ahí es una respuesta válida, no un dato faltante. El vale
//     (comisión del vendedor) ya no se captura aquí — se mueve a la
//     sección Comisiones, porque normalmente se calcula días después de
//     la venta.
//   - Si tipo_persona = MORAL: además se exigen Acta constitutiva, Poderes,
//     Comprobante de domicilio y Constancia de situación fiscal (la
//     identificación ya es obligatoria para ambos tipos de persona).
//   - Ramo OTROS (GMM, Vida, Daños — ver ramos.js): no hay vehículo, así
//     que no se piden tipo de vehículo, placas, fotos ni el mínimo de
//     documentos del vehículo; solo la identificación (y lo de persona
//     moral).
// Igual que evaluarCompletado(), pero además regresa CUÁLES requisitos
// faltan — para el botón "Completar": si no está listo, se le dice al
// operador exactamente qué le falta en vez de solo negarse en silencio.
// `registroParcial` (polizas_amparo.registro_parcial): pólizas creadas
// desde "No tengo la póliza" — solo capturan lo básico (folio, cobertura,
// vendedor, teléfono) porque la venta original nunca quedó registrada;
// no tiene sentido exigirles vigencia, placas, primas anuales ni
// documentación, porque esos datos sencillamente no existen aquí. Pero
// el tipo de pago (cómo se pagó esta cuota) SÍ aplica igual que a
// cualquier otra póliza — se captura aquí mismo, en el mismo formulario.
export function faltantesCompletado(f, { registroParcial = false, esAura = false } = {}) {
  const otrosRamos = esOtrosRamos(f);
  const amplLim = !otrosRamos && esAmpliaOLimitada(f.cobertura);
  const esMoral = f.tipo_persona === "MORAL";
  const grupoMinimo = amplLim
    ? [f.factura_path, f.t_circ_path, f.pol_ant_path, f.otro_path]
    : [fotosOk(f), f.factura_path, f.t_circ_path, f.pol_ant_path, f.otro_path];

  const detalle = {
    folio: !(f.folio && f.folio.trim()),
    cobertura: !(f.cobertura && f.cobertura.trim()),
    // Las externas cobran comisión según el tipo de vehículo (AURA según
    // su cobertura) — por eso se pide también en registro parcial.
    tipo: !esAura && !otrosRamos && !TIPOS_VEHICULO.includes(f.tipo),
    vigenciaFin: !registroParcial && !f.vigencia_fin,
    placas:
      !registroParcial && !otrosRamos && !(f.placas && f.placas.trim()),
    primas: !registroParcial
      ? !(
          n(f.prima_anual) > 0 &&
          n(f.prima_neta) > 0 &&
          n(f.prima_primer_pago) > 0 &&
          n(f.prima_primer_pago_neta) > 0
        )
      : !(n(f.prima_primer_pago) > 0 && n(f.prima_primer_pago_neta) > 0),
    pago: !(
      n(f.efectivo) > 0 ||
      n(f.cheque) > 0 ||
      n(f.tdc) > 0 ||
      n(f.pol_pend_pago) > 0
    ),
    autorizacion: n(f.tdc) > 0 && !(f.autorizacion && f.autorizacion.trim()),
    comprobanteTdc: n(f.tdc) > 0 && !f.comprobante_tdc_path,
    comprobanteCheque: n(f.cheque) > 0 && !f.comprobante_cheque_path,
    identif: !registroParcial && !f.identif_path,
    fotos: !registroParcial && amplLim && !fotosOk(f),
    fotosVerificadoNota:
      !registroParcial &&
      f.fotos_verificado &&
      !(f.fotos_verificado_nota && f.fotos_verificado_nota.trim()),
    documentoMinimo:
      !registroParcial && !otrosRamos && !grupoMinimo.some(Boolean),
    actaConstitutiva:
      !registroParcial && esMoral && !f.acta_constitutiva_path,
    poderes: !registroParcial && esMoral && !f.poderes_path,
    comprobanteDomicilio:
      !registroParcial && esMoral && !f.comprobante_domicilio_path,
    constanciaFiscal:
      !registroParcial && esMoral && !f.constancia_fiscal_path,
  };

  const labels = {
    folio: "Folio",
    cobertura: "Cobertura",
    tipo: "Tipo de vehículo (de la lista — define el % de comisión del vendedor)",
    vigenciaFin: "Vigencia fin",
    placas: "Placas",
    primas: registroParcial
      ? "Prima T. de la cuota y Prima N. de la cuota (ambas mayores a $0)"
      : "Prima T. Anual, Prima Neta Anual, Prima T. 1er Pago y Prima N. 1er Pago (todas mayores a $0)",
    pago: "Tipo de pago — marca al menos uno (Efectivo, Cheque/Dep., T. Crédito/Déb. o Pól. Pend. Pago)",
    autorizacion:
      "Autorización (obligatoria porque se pagó con T. Crédito/Déb.)",
    comprobanteTdc: "Comprobante de la terminal (TDC)",
    comprobanteCheque: "Comprobante de cheque / depósito",
    identif: "Identificación",
    fotos:
      "Fotos del vehículo (obligatorias por cobertura Amplia/Limitada — o marca Verificado con una nota)",
    fotosVerificadoNota:
      "Nota que explique dónde/cómo se verificaron las fotos del vehículo",
    documentoMinimo: amplLim
      ? "Mínimo un documento: Factura, T. Circulación, Póliza anterior u Otro"
      : "Mínimo un documento: Fotos, Factura, T. Circulación, Póliza anterior u Otro",
    actaConstitutiva: "Acta constitutiva (obligatoria por ser persona moral)",
    poderes: "Poderes (obligatorio por ser persona moral)",
    comprobanteDomicilio:
      "Comprobante de domicilio (obligatorio por ser persona moral)",
    constanciaFiscal:
      "Constancia de situación fiscal (obligatoria por ser persona moral)",
  };

  const mensajes = Object.keys(detalle)
    .filter((k) => detalle[k])
    .map((k) => labels[k]);
  return { detalle, mensajes, completo: mensajes.length === 0 };
}

export function evaluarCompletado(f, opts) {
  return faltantesCompletado(f, opts).completo;
}

// Botón de estado — reutilizado en las tablas de /corte y /polizas.
export function CompletarBadge({ completado, onClick }) {
  return completado ? (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold hover:bg-emerald-100 transition-colors"
    >
      ✓ Completo
    </button>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-bold hover:bg-amber-600 transition-colors animate-pulse"
    >
      Completar
    </button>
  );
}

// Campo reutilizable: adjunta/reemplaza/ve un comprobante (foto o PDF).
// Exportado — también se usa en el formulario "Nueva póliza" de /polizas.
// `nota`/`onNotaChange` son opcionales: cuando se pasan, el campo de nota
// aparece solo (sin switch) en cuanto ya hay un archivo adjunto — a
// diferencia de FotosVehiculoField, aquí no hace falta marcar nada a mano,
// el input se abre automáticamente porque la nota siempre acompaña a un
// archivo ya subido (nunca lo reemplaza). Se usa en "Otro" para poder
// explicar qué es el documento.
export function ComprobanteField({
  label,
  path,
  subiendo,
  onFile,
  onVer,
  obligatorio = true,
  nota,
  onNotaChange,
  notaPlaceholder = "Explica qué es este documento…",
}) {
  return (
    <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50/70 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Paperclip className="w-4 h-4 shrink-0 text-gray-400" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-gray-600">{label}</p>
            <p
              className={`text-[11px] ${path ? "text-emerald-600 font-semibold" : obligatorio ? "text-amber-600" : "text-gray-400"}`}
            >
              {subiendo
                ? "Subiendo…"
                : path
                  ? "✓ Comprobante adjunto"
                  : obligatorio
                    ? "Obligatorio — sube foto o PDF"
                    : "Opcional — sube foto o PDF"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {path && !subiendo && (
            <button
              type="button"
              onClick={onVer}
              className="text-xs font-bold text-[#1447e6] underline underline-offset-2"
            >
              Ver
            </button>
          )}
          <label
            className={`text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
              subiendo
                ? "bg-gray-200 text-gray-400 cursor-wait"
                : path
                  ? "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
                  : "bg-[#1447e6] text-white hover:bg-[#0f36b3]"
            }`}
          >
            {subiendo ? "..." : path ? "Cambiar" : "Subir"}
            <input
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              className="hidden"
              disabled={subiendo}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onFile(f);
              }}
            />
          </label>
        </div>
      </div>
      {onNotaChange && path && (
        <div className="mt-2.5">
          <textarea
            rows={2}
            value={nota || ""}
            onChange={(e) => onNotaChange(e.target.value)}
            placeholder={notaPlaceholder}
            className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-[#1447e6]/15 focus:border-[#1447e6] resize-none"
          />
        </div>
      )}
    </div>
  );
}

const esPdfPath = (path) => /\.pdf$/i.test(path || "");

// Miniatura de "Fotos del vehículo": la última foto subida al frente, con
// 1-2 tarjetas asomando detrás para dar la sensación de pila cuando hay
// más de una — y una insignia con el total. Un clic abre el carrusel con
// todas. Exportado — también se usa en /polizas y en la tabla de /corte.
export function FotosStackThumb({ paths, onClick, size = "w-11 h-11" }) {
  const [url, setUrl] = useState(null);
  const top = paths[paths.length - 1];
  const esPdf = esPdfPath(top);

  useEffect(() => {
    let vivo = true;
    setUrl(null);
    if (!top || esPdf) return;
    getDocumentoSignedUrl(top)
      .then((u) => {
        if (vivo) setUrl(u);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [top, esPdf]);

  if (!top) return null;

  return (
    <button
      type="button"
      onClick={onClick}
      title={`Ver ${paths.length} foto${paths.length > 1 ? "s" : ""}`}
      className={`relative shrink-0 ${size}`}
    >
      {paths.length > 2 && (
        <span className="absolute inset-0 translate-x-1.5 translate-y-1.5 rotate-3 rounded-lg bg-white border border-gray-200 shadow-sm" />
      )}
      {paths.length > 1 && (
        <span className="absolute inset-0 translate-x-0.5 translate-y-0.5 -rotate-2 rounded-lg bg-white border border-gray-200 shadow-sm" />
      )}
      <span className="absolute inset-0 rounded-lg bg-white border border-gray-200 shadow overflow-hidden flex items-center justify-center">
        {esPdf ? (
          <FileText className="w-4 h-4 text-gray-400" />
        ) : url ? (
          <img src={url} alt="" className="w-full h-full object-cover" />
        ) : (
          <span className="w-3 h-3 rounded-full border-2 border-gray-300 border-t-transparent animate-spin" />
        )}
      </span>
      {paths.length > 1 && (
        <span className="absolute -bottom-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#1447e6] text-white text-[9px] font-bold flex items-center justify-center leading-none">
          {paths.length}
        </span>
      )}
    </button>
  );
}

// Carrusel de todas las fotos del vehículo — se abre al picar la miniatura
// apilada. `onEliminar(indice)` es opcional: solo se ofrece "Eliminar" en
// el modal de captura, no en la vista de solo lectura de /corte.
export function FotosCarrusel({ paths, open, onClose, onEliminar }) {
  const [slides, setSlides] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [indice, setIndice] = useState(0);

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    setCargando(true);
    setIndice(0);
    Promise.all(
      (paths || []).map(async (p) => ({
        path: p,
        url: await getDocumentoSignedUrl(p),
      })),
    ).then((res) => {
      if (vivo) {
        setSlides(res);
        setCargando(false);
      }
    });
    return () => {
      vivo = false;
    };
  }, [open, paths]);

  if (!open) return null;
  const actual = slides[indice];

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
          <p className="text-sm font-bold text-[#1447e6]">
            Fotos del vehículo
            {slides.length > 1 ? ` — ${indice + 1}/${slides.length}` : ""}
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
            esPdfPath(actual.path) ? (
              <iframe
                src={actual.url}
                title={`Foto ${indice + 1}`}
                className="w-full h-full"
              />
            ) : (
              <img
                src={actual.url}
                alt={`Foto ${indice + 1}`}
                className="w-full h-full object-contain"
              />
            )
          ) : (
            <span className="text-xs text-gray-400">Sin fotos</span>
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
                key={s.path}
                type="button"
                onClick={() => setIndice(i)}
                className={`w-2 h-2 rounded-full transition-colors ${i === indice ? "bg-[#1447e6]" : "bg-gray-300"}`}
              />
            ))}
          </div>
        )}
        {onEliminar && actual && (
          <div className="px-5 pb-4 flex justify-center">
            <button
              type="button"
              onClick={() => {
                onEliminar(indice);
                setIndice((i) => Math.max(0, i - 1));
              }}
              className="text-[11px] font-bold text-red-500 hover:text-red-600"
            >
              Eliminar esta foto
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Variante de ComprobanteField solo para "Fotos del vehículo": mismo diseño
// que cualquier otro documento, pero con un switch (foquito) a la izquierda
// del botón "Subir" — al activarlo se reemplaza el botón de subida por una
// nota obligatoria (verificado en persona, o por qué no se pudo tomar la
// foto), sin exigir el archivo. Acepta selección múltiple: cada foto que
// se sube se apila con las anteriores en vez de reemplazarlas. Exportado —
// también se usa en /polizas.
export function FotosVehiculoField({
  paths = [],
  verificado,
  nota,
  subiendo,
  onFiles,
  onVerCarrusel,
  onToggleVerificado,
  onNotaChange,
  obligatorio = true,
  notaFalta = false,
}) {
  const tienePaths = paths.length > 0;
  return (
    <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50/70 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {tienePaths ? (
            <FotosStackThumb paths={paths} onClick={onVerCarrusel} />
          ) : (
            <Paperclip className="w-4 h-4 shrink-0 text-gray-400" />
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-gray-600">
              Fotos del vehículo
            </p>
            <p
              className={`text-[11px] ${verificado || tienePaths ? "text-emerald-600 font-semibold" : obligatorio ? "text-amber-600" : "text-gray-400"}`}
            >
              {verificado
                ? "✓ Verificado sin foto"
                : subiendo
                  ? "Subiendo…"
                  : tienePaths
                    ? `✓ ${paths.length} foto${paths.length > 1 ? "s" : ""} adjunta${paths.length > 1 ? "s" : ""}`
                    : obligatorio
                      ? "Obligatorio — sube foto o PDF"
                      : "Opcional — sube foto o PDF"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onToggleVerificado(!verificado)}
            title="Marcar como verificado sin subir foto"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none ${verificado ? "bg-[#1447e6]" : "bg-gray-300"}`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform duration-200 ${verificado ? "translate-x-[18px]" : "translate-x-[3px]"}`}
            />
          </button>
          {!verificado && (
            <label
              className={`text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                subiendo
                  ? "bg-gray-200 text-gray-400 cursor-wait"
                  : tienePaths
                    ? "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
                    : "bg-[#1447e6] text-white hover:bg-[#0f36b3]"
              }`}
            >
              {subiendo ? "..." : tienePaths ? "Agregar más" : "Subir"}
              <input
                type="file"
                accept="image/*,application/pdf"
                capture="environment"
                multiple
                className="hidden"
                disabled={subiendo}
                onChange={(e) => {
                  const files = e.target.files;
                  e.target.value = "";
                  if (files?.length) onFiles(files);
                }}
              />
            </label>
          )}
        </div>
      </div>
      {verificado && (
        <div className="mt-2.5">
          <textarea
            rows={2}
            value={nota}
            onChange={(e) => onNotaChange(e.target.value)}
            placeholder="Explica dónde/cómo verificaste el vehículo, o por qué no se pudo tomar la foto…"
            className={`w-full px-3 py-2 rounded-lg border bg-white text-xs text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-[#1447e6]/15 focus:border-[#1447e6] resize-none ${notaFalta ? "border-red-300 ring-2 ring-red-100" : "border-gray-200"}`}
          />
        </div>
      )}
    </div>
  );
}

// `row`: registro de polizas_amparo a completar, o null para no mostrar el modal.
// `onClose()`: se llama al cancelar/cerrar.
// `onSaved(registroActualizado)`: se llama tras guardar con éxito.
// `soloEditar`: abre el modal mostrando TODOS los datos de la póliza
// (aseguradora, no. de póliza, fecha de emisión, vigencia inicio, nombre
// del asegurado por partes, tipo/uso/servicio y el corte destino) en vez
// de solo lo que falta por capturar — para el botón "Editar" de la tabla,
// distinto del botón "Completar" que sigue mostrando solo lo pendiente.
export default function CompletarPolizaModal({
  row,
  usuario,
  onClose,
  onSaved,
  soloEditar = false,
}) {
  const [form, setForm] = useState({ ...VACIO });
  const [modalError, setModalError] = useState(null);
  const [accionGuardando, setAccionGuardando] = useState(null); // 'guardar' | 'completar' | null
  const guardando = accionGuardando !== null;
  const [intentoCompletar, setIntentoCompletar] = useState(false);
  const [subiendoComprobante, setSubiendoComprobante] = useState(null); // 'tdc' | 'cheque' | null
  const [subiendoDocumento, setSubiendoDocumento] = useState(null); // 'fotos' | 'factura' | 't_circ' | 'identif' | 'identif_reverso' | 'pol_ant' | 'otro' | null
  const [aura, setAura] = useState(null); // primas reales de AURA cuando row.poliza_id existe
  const [auraLoading, setAuraLoading] = useState(false);
  const [endosoAbierto, setEndosoAbierto] = useState(false);
  const [coberturasAura, setCoberturasAura] = useState([]); // nombres reales, cuando esAura
  const [vendedores, setVendedores] = useState([]); // catálogo, cuando no esAura
  const [carruselFotosAbierto, setCarruselFotosAbierto] = useState(false);

  // Póliza real de AURA (no capturada a mano en AMPARO): las primas se
  // leen de AURA y ya no se pueden editar aquí — ver services/primaAura.js.
  const esAura = !!row?.poliza_id;
  // Datos que vienen de AURA (vigencia, placas, serie, asegurado,
  // cobertura…): no se editan aquí — se corrigen en AURA y la
  // sincronización los actualiza (la BD también ignora cambios de la app,
  // ver migracion_cobro_duplicado_y_datos_aura.sql).
  const auraLock = esAura
    ? { disabled: true, title: "Viene de AURA — se corrige en AURA y aquí se actualiza solo" }
    : {};
  const lockCls = esAura ? " bg-gray-50 text-gray-500 cursor-not-allowed" : "";
  // Registro creado desde "No tengo la póliza" (ver PoliciasDia.jsx) — solo
  // trae folio/cobertura/vendedor/teléfono, nunca vigencia, vehículo,
  // primas ni documentación, porque esos datos no existen para esta venta.
  const esRegistroParcial = !!row?.registro_parcial;
  // GMM / Vida / Daños: sin vehículo (ni tipo, uso, servicio, placas, serie,
  // fotos, factura o T. circulación).
  const otrosRamos = esOtrosRamos(row);
  // Persona moral exige documentos adicionales — ver faltantesCompletado().
  const esMoral = form.tipo_persona === "MORAL";
  // Mientras no se confirme que AURA ya tiene el primer pago recibido, no
  // se puede describir "cómo" se pagó — sería inventar un cobro que AURA
  // no tiene registrado.
  const pagoBloqueado =
    esAura && (auraLoading || !aura || !aura.cuota1Pagada);
  // AURA confirmó que el primer pago NO se ha recibido: el cliente no pagó
  // al emitir. La única forma de pago que el operador puede capturar es
  // "Pól. Pend. Pago" (la escribe él, como siempre), para poder completar y
  // cerrar el corte de emisión. Cuando AURA lo reciba, la cuota 1 aparece
  // en el corte de ese día como "Completar pago" (ver CorteOperador /
  // cuotasAmparo).
  const auraSinCobro =
    esAura && !auraLoading && !!aura && !aura.cuota1Pagada;
  // Si la póliza es de AURA: catálogo real de coberturas, agregando la que
  // ya traiga el registro por si fuera una cobertura ya desactivada allá.
  const coberturaOpts = esAura
    ? form.cobertura && !coberturasAura.includes(form.cobertura)
      ? [form.cobertura, ...coberturasAura]
      : coberturasAura
    : otrosRamos
      ? COBERTURAS_OTROS_RAMOS
      : COBERTURA_OPT;

  useEffect(() => {
    if (!row?.poliza_id) {
      setAura(null);
      return;
    }
    let vivo = true;
    setAuraLoading(true);
    obtenerPrimaAura(row.poliza_id)
      .then((r) => {
        if (vivo) setAura(r);
      })
      .catch((e) => {
        if (vivo)
          setModalError(
            "No se pudo leer la información de AURA: " + e.message,
          );
      })
      .finally(() => {
        if (vivo) setAuraLoading(false);
      });
    return () => {
      vivo = false;
    };
  }, [row?.poliza_id]);

  // Para pólizas de AURA, "Cobertura" no es una categoría genérica sino el
  // nombre real del producto — se jala del mismo catálogo que usa la
  // emisión en AURA, igual que las primas (ver services/primaAura.js).
  useEffect(() => {
    if (!esAura) return;
    let vivo = true;
    fetchCoberturasActivas()
      .then((data) => {
        if (vivo)
          setCoberturasAura((data ?? []).map((c) => c.nombre).filter(Boolean));
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [esAura]);

  // Catálogo de vendedores para las pólizas capturadas en AMPARO. En las de
  // AURA el vendedor no se edita aquí: viene de AURA y lo mantiene al día
  // el trigger sincronizar_estatus_poliza_amparo (ver
  // archivos_apoyo/migracion_sync_vendedor_aura_amparo.sql).
  useEffect(() => {
    if (!row || esAura) return;
    let vivo = true;
    fetchVendedores()
      .then((data) => {
        if (vivo) setVendedores(data ?? []);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [row, esAura]);

  useEffect(() => {
    if (!row) return;
    setForm({
      aseguradora: row.aseguradora ?? "",
      numero_poliza: row.numero_poliza ?? "",
      ramo: row.ramo ?? "AUTOS",
      tipo_persona: row.tipo_persona ?? "FISICA",
      fecha_emision: row.fecha_emision ?? "",
      vigencia_inicio: row.vigencia_inicio ?? "",
      asegurado_nombre_pila: row.asegurado_nombre_pila ?? "",
      asegurado_apellido_paterno: row.asegurado_apellido_paterno ?? "",
      asegurado_apellido_materno: row.asegurado_apellido_materno ?? "",
      tipo: row.tipo ?? "",
      uso: row.uso ?? "",
      servicio: row.servicio ?? "",
      fecha_corte: row.fecha_corte ?? "",
      folio: row.folio ?? "",
      cobertura: row.cobertura ?? "",
      forma_pago: row.forma_pago ?? "",
      vigencia_fin: row.vigencia_fin ?? "",
      placas: row.placas ?? "",
      num_serie: row.num_serie ?? "",
      vendedor_id: row.vendedor_id != null ? String(row.vendedor_id) : "",
      vendedor_nombre: row.vendedor_nombre ?? "",
      telefono: row.telefono ?? "",
      prima_anual: row.prima_anual || "",
      prima_neta: row.prima_neta || "",
      prima_primer_pago: row.prima_primer_pago || "",
      prima_primer_pago_neta: row.prima_primer_pago_neta || "",
      pol_pend_pago: row.pol_pend_pago || "",
      efectivo: row.efectivo || "",
      cheque: row.cheque || "",
      tdc: row.tdc || "",
      autorizacion: row.autorizacion ?? "",
      fotos_path: Array.isArray(row.fotos_url)
        ? row.fotos_url
        : row.fotos_url
          ? [row.fotos_url]
          : [],
      factura_path: row.factura_url ?? null,
      t_circ_path: row.t_circ_url ?? null,
      identif_path: row.identif_url ?? null,
      identif_reverso_path: row.identif_reverso_url ?? null,
      pol_ant_path: row.pol_ant_url ?? null,
      otro_path: row.otro_url ?? null,
      otro_nota: row.otro_nota ?? "",
      acta_constitutiva_path: row.acta_constitutiva_url ?? null,
      poderes_path: row.poderes_url ?? null,
      comprobante_domicilio_path: row.comprobante_domicilio_url ?? null,
      constancia_fiscal_path: row.constancia_fiscal_url ?? null,
      fotos_verificado: row.fotos_verificado ?? false,
      fotos_verificado_nota: row.fotos_verificado_nota ?? "",
      observaciones: row.observaciones ?? "",
      comprobante_tdc_path: row.comprobante_tdc_url ?? null,
      comprobante_cheque_path: row.comprobante_cheque_url ?? null,
      endoso_path: row.endoso_url ?? null,
      endoso_nota: row.endoso_nota ?? "",
    });
    setModalError(null);
    setIntentoCompletar(false);
    setEndosoAbierto(!!row.endoso_url || !!row.endoso_nota);
  }, [row]);

  // Filas viejas solo traen asegurado_nombre (sin nombre/apellidos
  // separados). Si es de AURA se toman del cliente con el mismo corte que
  // usa registrarEnCorte() en services/polizas.js; si no, o si falla, el
  // nombre completo va en "Nombre(s)" para que al menos no salga vacío.
  useEffect(() => {
    if (!row) return;
    const sinPartes =
      !row.asegurado_nombre_pila &&
      !row.asegurado_apellido_paterno &&
      !row.asegurado_apellido_materno;
    if (!sinPartes || !row.asegurado_nombre) return;
    let vivo = true;
    const rellenar = (partes) => {
      if (!vivo) return;
      setForm((prev) =>
        prev.asegurado_nombre_pila ||
        prev.asegurado_apellido_paterno ||
        prev.asegurado_apellido_materno
          ? prev
          : { ...prev, ...partes },
      );
    };
    const soloNombre = { asegurado_nombre_pila: row.asegurado_nombre };
    if (!row.poliza_id) {
      rellenar(soloNombre);
      return;
    }
    supabase
      .from("polizas")
      .select("clientes(nombre, apellido)")
      .eq("id", row.poliza_id)
      .maybeSingle()
      .then(({ data }) => {
        const c = data?.clientes;
        if (!c?.nombre) return rellenar(soloNombre);
        const apellidos = (c.apellido || "").trim().split(/\s+/);
        rellenar({
          asegurado_nombre_pila: c.nombre.toUpperCase(),
          asegurado_apellido_paterno: (apellidos[0] || "").toUpperCase(),
          asegurado_apellido_materno: apellidos.slice(1).join(" ").toUpperCase(),
        });
      }, () => rellenar(soloNombre));
    return () => {
      vivo = false;
    };
  }, [row]);

  if (!row) return null;

  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // Igual que en guardar(): para pólizas de AURA las primas y (si aplica)
  // el bloqueo de "cómo se pagó" vienen de AURA, no de los inputs. Se usa
  // tanto al guardar como para saber en vivo qué le falta (chequeo abajo).
  // vendedor_id y vendedor_nombre siempre se guardan juntos — antes el
  // nombre era texto libre y se desincronizaba del id (que es lo que usa
  // Comisiones). En pólizas de AURA no se mandan: los pone el trigger.
  // Sin vendedor elegido se respeta lo que ya traía la fila (registros
  // viejos con un nombre escrito a mano que no está en el catálogo).
  function vendedorPayload(datos) {
    if (esAura) return {};
    if (!datos.vendedor_id) return {};
    const id = Number(datos.vendedor_id);
    if (id === 1) return { vendedor_id: 1, vendedor_nombre: "AMPARO" };
    const v = vendedores.find((x) => x.id === id);
    return {
      vendedor_id: id,
      vendedor_nombre: v
        ? `${v.nombre} ${v.apellido || ""}`.trim()
        : datos.vendedor_nombre || null,
    };
  }

  function construirDatos() {
    return {
      ...form,
      ...(esAura && aura
        ? {
            prima_anual: aura.primaAnual,
            prima_neta: aura.primaNetaAnual,
            prima_primer_pago: aura.primaPrimerPago,
            prima_primer_pago_neta: aura.primaPrimerPagoNeta,
          }
        : {}),
      ...(pagoBloqueado
        ? {
            efectivo: 0,
            cheque: 0,
            tdc: 0,
            pol_pend_pago: auraSinCobro ? form.pol_pend_pago : 0,
          }
        : {}),
    };
  }

  const chequeo = faltantesCompletado(construirDatos(), {
    registroParcial: esRegistroParcial,
    esAura,
  });
  // Los avisos rojos solo se activan después de intentar "Completar" — no
  // deben estorbar mientras el operador todavía está llenando el formulario.
  const falta = (k) => intentoCompletar && chequeo.detalle[k];
  const astCls = (k) => (falta(k) ? "text-red-500" : "text-gray-300");
  const campoCls = (k) =>
    `${inpModal}${falta(k) ? " border-red-300 ring-2 ring-red-100" : ""}`;
  const hoyIso = hoyISO();

  async function handleComprobanteChange(tipo, file) {
    if (file.size > MAX_COMPROBANTE_BYTES) {
      setModalError("El archivo es muy grande (máx. 8 MB).");
      return;
    }
    setModalError(null);
    setSubiendoComprobante(tipo);
    try {
      const basePath = `${usuario?.oficina_id ?? "sin-oficina"}/${hoyIso}/${row.id}/${tipo}`;
      const path = await subirComprobante(basePath, file);
      setF(`comprobante_${tipo}_path`, path);
    } catch (e) {
      setModalError("No se pudo subir el comprobante: " + e.message);
    } finally {
      setSubiendoComprobante(null);
    }
  }

  async function handleDocumentoChange(tipo, file) {
    if (file.size > MAX_DOCUMENTO_BYTES) {
      setModalError("El archivo es muy grande (máx. 8 MB).");
      return;
    }
    setModalError(null);
    setSubiendoDocumento(tipo);
    try {
      const basePath = `${usuario?.oficina_id ?? "sin-oficina"}/${hoyIso}/${row.id}/${tipo}`;
      const path = await subirDocumento(basePath, file);
      setF(`${tipo}_path`, path);
    } catch (e) {
      setModalError("No se pudo subir el documento: " + e.message);
    } finally {
      setSubiendoDocumento(null);
    }
  }

  // A diferencia de handleDocumentoChange() (un archivo reemplaza al
  // anterior), aquí cada foto se apila con las que ya había — por eso cada
  // una sube a su propia ruta (con un id único) en vez de compartir un
  // basePath fijo que se sobrescribiría.
  async function handleFotosChange(files) {
    const lista = Array.from(files || []);
    if (!lista.length) return;
    const grande = lista.find((f) => f.size > MAX_DOCUMENTO_BYTES);
    if (grande) {
      setModalError("El archivo es muy grande (máx. 8 MB).");
      return;
    }
    setModalError(null);
    setSubiendoDocumento("fotos");
    try {
      const nuevas = [];
      for (const file of lista) {
        const id =
          crypto.randomUUID?.() ??
          `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const basePath = `${usuario?.oficina_id ?? "sin-oficina"}/${hoyIso}/${row.id}/fotos/${id}`;
        nuevas.push(await subirDocumento(basePath, file));
      }
      setForm((f) => ({ ...f, fotos_path: [...f.fotos_path, ...nuevas] }));
    } catch (e) {
      setModalError("No se pudo subir una de las fotos: " + e.message);
    } finally {
      setSubiendoDocumento(null);
    }
  }

  function handleEliminarFoto(indice) {
    setForm((f) => ({
      ...f,
      fotos_path: f.fotos_path.filter((_, i) => i !== indice),
    }));
  }

  async function handleEndosoChange(file) {
    if (file.size > MAX_COMPROBANTE_BYTES) {
      setModalError("El archivo es muy grande (máx. 8 MB).");
      return;
    }
    setModalError(null);
    setSubiendoComprobante("endoso");
    try {
      const basePath = `${usuario?.oficina_id ?? "sin-oficina"}/${hoyIso}/${row.id}/endoso`;
      const path = await subirComprobante(basePath, file);
      setF("endoso_path", path);
    } catch (e) {
      setModalError("No se pudo subir el endoso: " + e.message);
    } finally {
      setSubiendoComprobante(null);
    }
  }

  async function handleVerDocumento(path) {
    try {
      await verDocumento(path);
    } catch (e) {
      setModalError("No se pudo abrir el documento: " + e.message);
    }
  }

  async function handleVer(path) {
    try {
      await verComprobante(path);
    } catch (e) {
      setModalError("No se pudo abrir el comprobante: " + e.message);
    }
  }

  // completar=false ("Guardar"): guarda lo que haya, sin exigir nada — así
  // el operador puede ir armando la póliza poco a poco y admin/analista ya
  // ven el avance en BD, aunque falten datos.
  // completar=true ("Completar"): si falta algo, NO guarda nada — solo
  // avisa (SweetAlert + resaltado rojo en los campos) qué falta. Si ya
  // está todo, guarda y marca completado=true.
  async function guardar(e, completar) {
    e.preventDefault();
    if (guardando) return;
    setModalError(null);
    if (esAura && auraLoading) {
      setModalError("Espera a que termine de cargar la información de AURA.");
      return;
    }
    const datos = construirDatos();
    const chk = faltantesCompletado(datos, {
      registroParcial: esRegistroParcial,
      esAura,
    });
    if (completar && !chk.completo) {
      setIntentoCompletar(true);
      await Swal.fire({
        icon: "warning",
        title: "Todavía no se puede completar",
        html: `<p style="text-align:left; margin:0 0 8px;">Falta lo siguiente:</p><ul style="text-align:left; margin:0; padding-left:1.2em;">${chk.mensajes.map((m) => `<li>${m}</li>`).join("")}</ul>`,
        confirmButtonText: "Entendido",
        confirmButtonColor: "#1447e6",
      });
      return;
    }
    setAccionGuardando(completar ? "completar" : "guardar");
    try {
      // Si las 3 partes vienen vacías (fila vieja capturada antes de que
      // existieran estos campos separados) se conserva el nombre que ya
      // tenía en vez de borrarlo.
      const nombrePartes = [
        datos.asegurado_nombre_pila,
        datos.asegurado_apellido_paterno,
        datos.asegurado_apellido_materno,
      ]
        .filter(Boolean)
        .join(" ")
        .trim();
      const payload = {
        aseguradora: datos.aseguradora || row.aseguradora,
        numero_poliza: datos.numero_poliza || row.numero_poliza,
        tipo_persona: datos.tipo_persona || "FISICA",
        fecha_emision: datos.fecha_emision || null,
        vigencia_inicio: datos.vigencia_inicio || null,
        asegurado_nombre: nombrePartes || row.asegurado_nombre || null,
        asegurado_nombre_pila: datos.asegurado_nombre_pila || null,
        asegurado_apellido_paterno: datos.asegurado_apellido_paterno || null,
        asegurado_apellido_materno: datos.asegurado_apellido_materno || null,
        tipo: datos.tipo || null,
        uso: datos.uso || null,
        servicio: datos.servicio || null,
        fecha_corte: datos.fecha_corte || row.fecha_corte,
        folio: datos.folio || null,
        cobertura: datos.cobertura || null,
        forma_pago: datos.forma_pago || null,
        vigencia_fin: datos.vigencia_fin || null,
        placas: datos.placas || null,
        num_serie: datos.num_serie ? datos.num_serie.toUpperCase() : null,
        ...vendedorPayload(datos),
        telefono: datos.telefono || null,
        prima_anual: n(datos.prima_anual),
        prima_neta: n(datos.prima_neta),
        prima_primer_pago: n(datos.prima_primer_pago),
        prima_primer_pago_neta: n(datos.prima_primer_pago_neta),
        pol_pend_pago: n(datos.pol_pend_pago),
        efectivo: n(datos.efectivo),
        cheque: n(datos.cheque),
        tdc: n(datos.tdc),
        autorizacion: datos.autorizacion || null,
        fotos_url: datos.fotos_path,
        factura_url: datos.factura_path,
        t_circ_url: datos.t_circ_path,
        identif_url: datos.identif_path,
        identif_reverso_url: datos.identif_reverso_path,
        pol_ant_url: datos.pol_ant_path,
        otro_url: datos.otro_path,
        otro_nota: datos.otro_path ? datos.otro_nota || null : null,
        acta_constitutiva_url: datos.acta_constitutiva_path,
        poderes_url: datos.poderes_path,
        comprobante_domicilio_url: datos.comprobante_domicilio_path,
        constancia_fiscal_url: datos.constancia_fiscal_path,
        fotos_verificado: datos.fotos_verificado,
        fotos_verificado_nota: datos.fotos_verificado
          ? datos.fotos_verificado_nota || null
          : null,
        observaciones: datos.observaciones || null,
        comprobante_tdc_url: datos.comprobante_tdc_path,
        comprobante_cheque_url: datos.comprobante_cheque_path,
        endoso_url: datos.endoso_path,
        endoso_nota: datos.endoso_nota || null,
        completado: chk.completo,
      };
      const { data, error } = await supabase
        .from("polizas_amparo")
        .update(payload)
        .eq("id", row.id)
        .select()
        .single();
      if (error) throw error;
      onSaved(data);
    } catch (e) {
      // Candado de primas (BD): la comisión del primer pago ya se pagó —
      // se muestra el motivo tal cual.
      if (/ya no se puede cambiar/i.test(e?.message || "")) {
        await Swal.fire({
          icon: "warning",
          title: "No se puede cambiar la prima",
          text: e.message,
          confirmButtonText: "Entendido",
          confirmButtonColor: "#1447e6",
        });
        return;
      }
      // El caso más común de error aquí es haber cambiado "¿A qué corte
      // se registra esta póliza?" a un día cuyo corte ya está cerrado:
      // la política RLS de polizas_amparo (WITH CHECK … NOT
      // corte_esta_cerrado(fecha_corte, oficina_id)) rechaza el UPDATE
      // con un 403 / "new row violates row-level security policy". Ese
      // mensaje crudo no le dice nada al operador — lo traducimos a un
      // aviso claro en vez de volcarlo en el recuadro rojo del modal.
      const corteDestino = datos.fecha_corte || row.fecha_corte;
      const corteCambiado = corteDestino !== row.fecha_corte;
      const esRls =
        e?.code === "42501" ||
        /row-level security|violates row-level/i.test(e?.message || "");
      if (esRls && corteCambiado) {
        const fmt = corteDestino.split("-").reverse().join("/");
        await Swal.fire({
          icon: "warning",
          title: "Ese corte ya está cerrado",
          html: `<p style="text-align:left; margin:0;">No se puede mover la póliza al corte del <strong>${fmt}</strong> porque ya fue cerrado. Elige un día cuyo corte siga abierto, o pide que reabran ese corte.</p>`,
          confirmButtonText: "Entendido",
          confirmButtonColor: "#1447e6",
        });
        return;
      }
      if (esRls) {
        await Swal.fire({
          icon: "warning",
          title: "No se pudo guardar",
          text: "No tienes permiso para guardar estos cambios, o el corte de esta póliza ya está cerrado.",
          confirmButtonText: "Entendido",
          confirmButtonColor: "#1447e6",
        });
        return;
      }
      setModalError(e.message);
    } finally {
      setAccionGuardando(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white rounded-t-2xl">
          <div>
            <p className="text-sm font-bold text-[#1447e6] flex items-center gap-1.5">
              {soloEditar ? "Editar póliza" : "Completar registro"}
              {esAura && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
                  <Lock className="w-2.5 h-2.5" /> Vinculada a AURA
                </span>
              )}
              {row.registro_parcial && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  Registro parcial — pago sin póliza completa
                </span>
              )}
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              Póliza{" "}
              <strong className="font-mono">{row.numero_poliza || "—"}</strong>{" "}
              · {row.asegurado_nombre || "—"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-400 hover:text-gray-600"
          >
            ✕
          </button>
        </div>

        <form onSubmit={(e) => guardar(e, false)} className="p-6 space-y-5">
          {modalError && (
            <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs font-semibold text-red-700 flex items-center justify-between">
              {modalError}
              <button
                type="button"
                onClick={() => setModalError(null)}
                className="text-red-400 hover:text-red-600 ml-3"
              >
                ✕
              </button>
            </div>
          )}

          {soloEditar && (
            <div>
              <label className={lblModal}>
                ¿A qué corte se registra esta póliza?
              </label>
              <input
                type="date"
                value={form.fecha_corte}
                max={hoyISO()}
                onChange={(e) => setF("fecha_corte", e.target.value)}
                className={inpModal + " sm:w-56"}
              />
              <p className="text-[11px] text-gray-400 mt-1.5">
                Cambiar esta fecha mueve la póliza al corte de ese día. No se
                puede mover a un corte ya cerrado.
              </p>
            </div>
          )}

          {soloEditar && (
            <div>
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                Identidad de la póliza
              </p>
              <div className="mb-4">
                <label className={lblModal}>Tipo de persona</label>
                <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-1">
                  <button
                    type="button"
                    onClick={() => setF("tipo_persona", "FISICA")}
                    className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      form.tipo_persona === "FISICA"
                        ? "bg-white text-[#1447e6] shadow-sm"
                        : "text-gray-400 hover:text-gray-600"
                    }`}
                  >
                    Persona física
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        tipo_persona: "MORAL",
                        asegurado_apellido_paterno: "",
                        asegurado_apellido_materno: "",
                      }))
                    }
                    className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      form.tipo_persona === "MORAL"
                        ? "bg-white text-[#1447e6] shadow-sm"
                        : "text-gray-400 hover:text-gray-600"
                    }`}
                  >
                    Persona moral
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className={lblModal}>Aseguradora</label>
                  {esAura ? (
                    <div
                      className={`${inpModal} bg-gray-50 text-gray-500 font-semibold cursor-not-allowed`}
                    >
                      {form.aseguradora || "—"}
                    </div>
                  ) : (
                    <input
                      value={form.aseguradora}
                      onChange={(e) =>
                        setF("aseguradora", e.target.value.toUpperCase())
                      }
                      className={inpModal}
                    />
                  )}
                </div>
                <div>
                  <label className={lblModal}>No. de póliza</label>
                  {esAura ? (
                    <div
                      className={`${inpModal} bg-gray-50 text-gray-500 font-semibold cursor-not-allowed font-mono`}
                    >
                      {form.numero_poliza || "—"}
                    </div>
                  ) : (
                    <input
                      value={form.numero_poliza}
                      onChange={(e) => setF("numero_poliza", e.target.value)}
                      className={inpModal + " font-mono"}
                    />
                  )}
                </div>
                {!esRegistroParcial && (
                  <div>
                    <label className={lblModal}>Fecha de emisión</label>
                    <input
                      type="date"
                      value={form.fecha_emision}
                    {...auraLock}
                      onChange={(e) => setF("fecha_emision", e.target.value)}
                      className={inpModal + lockCls}
                    />
                  </div>
                )}
                {!esRegistroParcial && (
                  <div>
                    <label className={lblModal}>Vigencia inicio</label>
                    <input
                      type="date"
                      value={form.vigencia_inicio}
                    {...auraLock}
                      onChange={(e) => setF("vigencia_inicio", e.target.value)}
                      className={inpModal + lockCls}
                    />
                  </div>
                )}
                <div>
                  <label className={lblModal}>
                    {esMoral ? "Nombre de la Empresa" : "Nombre(s) de NA"}
                  </label>
                  <input
                    value={form.asegurado_nombre_pila}
                    {...auraLock}
                    onChange={(e) =>
                      setF(
                        "asegurado_nombre_pila",
                        e.target.value.toUpperCase(),
                      )
                    }
                    className={inpModal + lockCls}
                  />
                </div>
                {!esMoral && (
                  <>
                    <div>
                      <label className={lblModal}>Apellido paterno</label>
                      <input
                        value={form.asegurado_apellido_paterno}
                    {...auraLock}
                        onChange={(e) =>
                          setF(
                            "asegurado_apellido_paterno",
                            e.target.value.toUpperCase(),
                          )
                        }
                        className={inpModal + lockCls}
                      />
                    </div>
                    <div>
                      <label className={lblModal}>Apellido materno</label>
                      <input
                        value={form.asegurado_apellido_materno}
                    {...auraLock}
                        onChange={(e) =>
                          setF(
                            "asegurado_apellido_materno",
                            e.target.value.toUpperCase(),
                          )
                        }
                        className={inpModal + lockCls}
                      />
                    </div>
                  </>
                )}
                {!esAura && !otrosRamos && (
                  <div>
                    <label className={lblModal}>
                      Tipo de vehículo <span className="text-red-400">*</span>
                    </label>
                    <select
                      value={form.tipo}
                      onChange={(e) => setF("tipo", e.target.value)}
                      className={inpModal}
                    >
                      <option value="">Selecciona...</option>
                      {TIPO_OPT.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  </div>
                )}
                {!esRegistroParcial && !otrosRamos && (
                  <div>
                    <label className={lblModal}>Uso</label>
                    <input
                      value={form.uso}
                    {...auraLock}
                      onChange={(e) =>
                        setF("uso", e.target.value.toUpperCase())
                      }
                      className={inpModal + lockCls}
                    />
                  </div>
                )}
                {!esRegistroParcial && !otrosRamos && (
                  <div>
                    <label className={lblModal}>Servicio</label>
                    <input
                      value={form.servicio}
                    {...auraLock}
                      onChange={(e) =>
                        setF("servicio", e.target.value.toUpperCase())
                      }
                      className={inpModal + lockCls}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-3">
              Datos de la póliza
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className={lblModal}>
                  Folio <span className={astCls("folio")}>*</span>
                </label>
                <input
                  value={form.folio}
                  onChange={(e) => setF("folio", e.target.value.toUpperCase())}
                  placeholder="Ej. T0455"
                  className={campoCls("folio")}
                />
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className={lblModal}>
                  Cobertura <span className={astCls("cobertura")}>*</span>
                </label>
                <select
                  value={form.cobertura}
                    {...auraLock}
                  onChange={(e) => setF("cobertura", e.target.value)}
                  className={campoCls("cobertura") + lockCls}
                >
                  <option value="">Selecciona...</option>
                  {coberturaOpts.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </div>
              {!esAura && (
                <div>
                  <label className={lblModal}>Forma de pago</label>
                  <select
                    value={form.forma_pago}
                    onChange={(e) => setF("forma_pago", e.target.value)}
                    className={inpModal}
                  >
                    {(esRegistroParcial
                      ? FORMA_PAGO_OPT_PARCIAL
                      : FORMA_PAGO_OPT
                    )
                      .filter(
                        (f) =>
                          !esRegistroParcial ||
                          (DIVISOR_PAGO[f] ?? 1) >= (row.num_cuota_pago ?? 2),
                      )
                      .map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                  </select>
                  {esRegistroParcial && (
                    <p className="text-[10px] text-gray-400 mt-1">
                      Cambia las parcialidades restantes de esta cuota{" "}
                      {row.num_cuota_pago} en adelante.
                    </p>
                  )}
                </div>
              )}
              {!esRegistroParcial && (
                <div>
                  <label className={lblModal}>
                    Vigencia fin{" "}
                    <span className={astCls("vigenciaFin")}>*</span>
                  </label>
                  <input
                    type="date"
                    value={form.vigencia_fin}
                    {...auraLock}
                    onChange={(e) => setF("vigencia_fin", e.target.value)}
                    className={campoCls("vigenciaFin") + lockCls}
                  />
                </div>
              )}
              {!esRegistroParcial && !otrosRamos && (
                <div>
                  <label className={lblModal}>
                    Placas <span className={astCls("placas")}>*</span>
                  </label>
                  <input
                    value={form.placas}
                    {...auraLock}
                    onChange={(e) =>
                      setF("placas", e.target.value.toUpperCase())
                    }
                    placeholder="Ej. ABC-123 o TRÁMITE"
                    className={campoCls("placas") + lockCls}
                  />
                </div>
              )}
              {!esRegistroParcial && !otrosRamos && (
                <div>
                  <label className={lblModal}>Número de serie</label>
                  <input
                    value={form.num_serie}
                    {...auraLock}
                    onChange={(e) =>
                      setF("num_serie", e.target.value.toUpperCase())
                    }
                    placeholder="Opcional — VIN del vehículo"
                    className={inpModal + lockCls}
                  />
                </div>
              )}
              <div className="col-span-2 sm:col-span-3">
                <label className={lblModal}>Vendedor</label>
                {esAura ? (
                  <input
                    value={form.vendedor_nombre || "AMPARO"}
                    disabled
                    title="Viene de AURA — se cambia desde la póliza en AURA"
                    className={
                      inpModal + " bg-gray-100 text-gray-500 cursor-not-allowed"
                    }
                  />
                ) : (
                  <SelectTypeahead
                    value={form.vendedor_id}
                    onChange={(e) => setF("vendedor_id", e.target.value)}
                    className={inpModal}
                  >
                    <option value="">
                      {form.vendedor_nombre && !form.vendedor_id
                        ? `${form.vendedor_nombre} (no está en el catálogo)`
                        : "Selecciona un vendedor"}
                    </option>
                    <option value="1">AMPARO (sin vendedor)</option>
                    {vendedores
                      .filter(
                        (v) =>
                          v.id !== 1 &&
                          (v.activo || String(v.id) === form.vendedor_id),
                      )
                      .map((v) => (
                        <option key={v.id} value={String(v.id)}>
                          {v.nombre} {v.apellido || ""}
                          {v.codigo ? ` (${v.codigo})` : ""}
                        </option>
                      ))}
                  </SelectTypeahead>
                )}
              </div>
              <div>
                <label className={lblModal}>Teléfono</label>
                <input
                  type="tel"
                  value={form.telefono}
                  onChange={(e) => setF("telefono", e.target.value)}
                  placeholder="Opcional"
                  className={inpModal}
                />
              </div>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-3 flex items-center gap-1.5">
              Montos y cobro
              {esAura && (
                <span className="inline-flex items-center gap-1 normal-case tracking-normal font-semibold text-gray-400">
                  <Lock className="w-3 h-3" />{" "}
                  {auraLoading
                    ? "leyendo de AURA…"
                    : "primas desde AURA, solo lectura"}
                </span>
              )}
              {esRegistroParcial && (
                <span className="normal-case tracking-normal font-semibold text-gray-400">
                  solo la cuota {row.num_cuota_pago} — no hay prima anual porque
                  la póliza no está registrada
                </span>
              )}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {(esRegistroParcial
                ? [
                    {
                      k: "prima_primer_pago",
                      label: "Prima T. de la cuota",
                      auraVal: undefined,
                    },
                    {
                      k: "prima_primer_pago_neta",
                      label: "Prima N. de la cuota",
                      auraVal: undefined,
                    },
                  ]
                : [
                    {
                      k: "prima_anual",
                      label: "Prima T. Anual",
                      auraVal: aura?.primaAnual,
                    },
                    {
                      k: "prima_neta",
                      label: "Prima Neta Anual",
                      auraVal: aura?.primaNetaAnual,
                    },
                    {
                      k: "prima_primer_pago",
                      label: "Prima T. 1er Pago",
                      auraVal: aura?.primaPrimerPago,
                    },
                    {
                      k: "prima_primer_pago_neta",
                      label: "Prima N. 1er Pago",
                      auraVal: aura?.primaPrimerPagoNeta,
                    },
                  ]
              ).map((f) => (
                <div key={f.k}>
                  <label className={lblModal}>
                    {f.label} <span className={astCls("primas")}>*</span>
                  </label>
                  {esAura ? (
                    <div
                      className={`${campoCls("primas")} bg-gray-50 text-gray-500 font-semibold cursor-not-allowed`}
                    >
                      {auraLoading
                        ? "…"
                        : `$${n(f.auraVal).toLocaleString("es-MX", { minimumFractionDigits: 2 })}`}
                    </div>
                  ) : (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form[f.k]}
                      onChange={(e) => setF(f.k, e.target.value)}
                      placeholder="0.00"
                      className={campoCls("primas")}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-3">
              Tipo de pago
              {falta("pago") && (
                <span className="text-red-500 normal-case tracking-normal ml-1">
                  — marca al menos uno
                </span>
              )}
            </p>
            {esAura && pagoBloqueado && (
              <div className="mb-3 flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-700">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                {auraLoading
                  ? "Verificando con AURA…"
                  : auraSinCobro
                    ? "AURA aún no registra el cobro del primer pago — solo se puede capturar como Pól. Pend. Pago. Cuando se reciba en AURA, aparecerá en el corte de ese día para completar cómo se pagó. Si el cliente ya pagó, primero recíbelo en AURA y vuelve a abrir este registro."
                    : "No se pudo confirmar con AURA si ya se recibió el primer pago."}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className={lblModal}>Efectivo</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={pagoBloqueado}
                  value={pagoBloqueado ? 0 : form.efectivo}
                  onChange={(e) => setF("efectivo", e.target.value)}
                  placeholder="0.00"
                  className={`${campoCls("pago")} disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed`}
                />
              </div>
              <div>
                <label className={lblModal}>Transf / Dep.</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={pagoBloqueado}
                  value={pagoBloqueado ? 0 : form.cheque}
                  onChange={(e) => setF("cheque", e.target.value)}
                  placeholder="0.00"
                  className={`${campoCls("pago")} disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed`}
                />
              </div>
              <div>
                <label className={lblModal}>T. Crédito/Déb.</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={pagoBloqueado}
                  value={pagoBloqueado ? 0 : form.tdc}
                  onChange={(e) => setF("tdc", e.target.value)}
                  placeholder="0.00"
                  className={`${campoCls("pago")} disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed`}
                />
              </div>
              <div>
                <label className={lblModal}>Pól. Pend. Pago</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={pagoBloqueado && !auraSinCobro}
                  value={
                    pagoBloqueado && !auraSinCobro ? 0 : form.pol_pend_pago
                  }
                  onChange={(e) => setF("pol_pend_pago", e.target.value)}
                  placeholder="0.00"
                  className={`${campoCls("pago")} disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed`}
                />
              </div>
            </div>
            {!pagoBloqueado && n(form.tdc) > 0 && (
              <div className="mt-4">
                <label className={lblModal}>
                  Autorización <span className={astCls("autorizacion")}>*</span>
                </label>
                <input
                  value={form.autorizacion}
                  onChange={(e) =>
                    setF("autorizacion", e.target.value.toUpperCase())
                  }
                  placeholder="Código de autorización"
                  className={campoCls("autorizacion") + " sm:max-w-xs"}
                />
              </div>
            )}
            {!pagoBloqueado && (n(form.cheque) > 0 || n(form.tdc) > 0) && (
              <div className="mt-3 space-y-2">
                {n(form.cheque) > 0 && (
                  <ComprobanteField
                    label="Comprobante de cheque / depósito / transferencia"
                    path={form.comprobante_cheque_path}
                    subiendo={subiendoComprobante === "cheque"}
                    onFile={(f) => handleComprobanteChange("cheque", f)}
                    onVer={() => handleVer(form.comprobante_cheque_path)}
                  />
                )}
                {n(form.tdc) > 0 && (
                  <ComprobanteField
                    label="Comprobante de la terminal (ticket TDC)"
                    path={form.comprobante_tdc_path}
                    subiendo={subiendoComprobante === "tdc"}
                    onFile={(f) => handleComprobanteChange("tdc", f)}
                    onVer={() => handleVer(form.comprobante_tdc_path)}
                  />
                )}
              </div>
            )}
          </div>

          <div>
            {!endosoAbierto ? (
              <button
                type="button"
                onClick={() => setEndosoAbierto(true)}
                className="flex items-center gap-1.5 text-xs font-semibold text-[#1447e6] hover:text-[#0f36b3]"
              >
                <FileSignature className="w-3.5 h-3.5" />
                Adjuntar endoso
              </button>
            ) : (
              <div className="rounded-xl border border-gray-200 bg-gray-50/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-gray-500 uppercase tracking-wide">
                    <FileSignature className="w-3.5 h-3.5" />
                    Endoso
                  </p>
                  {!form.endoso_path && !form.endoso_nota && (
                    <button
                      type="button"
                      onClick={() => setEndosoAbierto(false)}
                      className="text-[11px] font-semibold text-gray-400 hover:text-gray-600"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
                <ComprobanteField
                  label="Archivo del endoso"
                  path={form.endoso_path}
                  subiendo={subiendoComprobante === "endoso"}
                  onFile={handleEndosoChange}
                  onVer={() => handleVer(form.endoso_path)}
                  obligatorio={false}
                />
                <div>
                  <label className={lblModal}>Nota (opcional)</label>
                  <textarea
                    value={form.endoso_nota}
                    onChange={(e) => setF("endoso_nota", e.target.value)}
                    placeholder="Detalle del endoso…"
                    className={inpModal + " h-16 resize-none"}
                  />
                </div>
              </div>
            )}
          </div>

          {!esRegistroParcial && (
            <div>
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-1">
                Documentación recibida
              </p>
              <p className="text-[11px] text-gray-400 mb-3">
                Identificación siempre obligatoria.{" "}
                {otrosRamos
                  ? "Póliza anterior u Otro, opcionales."
                  : esAmpliaOLimitada(form.cobertura)
                  ? "Cobertura amplia/limitada: fotos también obligatorias (o marca Verificado con una nota), y mínimo una de Factura, T. Circulación, Póliza anterior u Otro."
                  : "Mínimo una de Fotos, Factura, T. Circulación, Póliza anterior u Otro."}
                {esMoral &&
                  " Por ser persona moral, también son obligatorios Acta constitutiva, Poderes, Comprobante de domicilio y Constancia de situación fiscal."}
              </p>
              <div className="space-y-2">
                <ComprobanteField
                  label="Identificación (frente)"
                  path={form.identif_path}
                  subiendo={subiendoDocumento === "identif"}
                  onFile={(f) => handleDocumentoChange("identif", f)}
                  onVer={() => handleVerDocumento(form.identif_path)}
                />
                <ComprobanteField
                  label="Identificación (reverso)"
                  path={form.identif_reverso_path}
                  subiendo={subiendoDocumento === "identif_reverso"}
                  onFile={(f) => handleDocumentoChange("identif_reverso", f)}
                  onVer={() => handleVerDocumento(form.identif_reverso_path)}
                  obligatorio={false}
                />
                {!otrosRamos && (
                  <>
                    <FotosVehiculoField
                      paths={form.fotos_path}
                      verificado={form.fotos_verificado}
                      nota={form.fotos_verificado_nota}
                      subiendo={subiendoDocumento === "fotos"}
                      onFiles={handleFotosChange}
                      onVerCarrusel={() => setCarruselFotosAbierto(true)}
                      onToggleVerificado={(v) => setF("fotos_verificado", v)}
                      onNotaChange={(v) => setF("fotos_verificado_nota", v)}
                      obligatorio={esAmpliaOLimitada(form.cobertura)}
                      notaFalta={falta("fotosVerificadoNota")}
                    />
                    <ComprobanteField
                      label="Factura"
                      path={form.factura_path}
                      subiendo={subiendoDocumento === "factura"}
                      onFile={(f) => handleDocumentoChange("factura", f)}
                      onVer={() => handleVerDocumento(form.factura_path)}
                      obligatorio={false}
                    />
                    <ComprobanteField
                      label="Tarjeta de circulación"
                      path={form.t_circ_path}
                      subiendo={subiendoDocumento === "t_circ"}
                      onFile={(f) => handleDocumentoChange("t_circ", f)}
                      onVer={() => handleVerDocumento(form.t_circ_path)}
                      obligatorio={false}
                    />
                  </>
                )}
                <ComprobanteField
                  label="Póliza anterior"
                  path={form.pol_ant_path}
                  subiendo={subiendoDocumento === "pol_ant"}
                  onFile={(f) => handleDocumentoChange("pol_ant", f)}
                  onVer={() => handleVerDocumento(form.pol_ant_path)}
                  obligatorio={false}
                />
                <ComprobanteField
                  label="Otro"
                  path={form.otro_path}
                  subiendo={subiendoDocumento === "otro"}
                  onFile={(f) => handleDocumentoChange("otro", f)}
                  onVer={() => handleVerDocumento(form.otro_path)}
                  obligatorio={false}
                  nota={form.otro_nota}
                  onNotaChange={(v) => setF("otro_nota", v)}
                />
                {esMoral && (
                  <>
                    <ComprobanteField
                      label="Acta constitutiva"
                      path={form.acta_constitutiva_path}
                      subiendo={subiendoDocumento === "acta_constitutiva"}
                      onFile={(f) =>
                        handleDocumentoChange("acta_constitutiva", f)
                      }
                      onVer={() =>
                        handleVerDocumento(form.acta_constitutiva_path)
                      }
                    />
                    <ComprobanteField
                      label="Poderes"
                      path={form.poderes_path}
                      subiendo={subiendoDocumento === "poderes"}
                      onFile={(f) => handleDocumentoChange("poderes", f)}
                      onVer={() => handleVerDocumento(form.poderes_path)}
                    />
                    <ComprobanteField
                      label="Comprobante de domicilio"
                      path={form.comprobante_domicilio_path}
                      subiendo={subiendoDocumento === "comprobante_domicilio"}
                      onFile={(f) =>
                        handleDocumentoChange("comprobante_domicilio", f)
                      }
                      onVer={() =>
                        handleVerDocumento(form.comprobante_domicilio_path)
                      }
                    />
                    <ComprobanteField
                      label="Constancia de situación fiscal"
                      path={form.constancia_fiscal_path}
                      subiendo={subiendoDocumento === "constancia_fiscal"}
                      onFile={(f) =>
                        handleDocumentoChange("constancia_fiscal", f)
                      }
                      onVer={() =>
                        handleVerDocumento(form.constancia_fiscal_path)
                      }
                    />
                  </>
                )}
              </div>
            </div>
          )}

          <div>
            <label className={lblModal}>Observaciones</label>
            <textarea
              rows={3}
              value={form.observaciones}
              onChange={(e) => setF("observaciones", e.target.value)}
              placeholder="Notas adicionales, irregularidades, comentarios…"
              className={inpModal + " resize-none"}
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-all"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              title="Guarda lo que ya llenaste, aunque falten datos"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#1447e6]/30 text-[#1447e6] hover:bg-[#1447e6]/5 text-sm font-bold disabled:opacity-50 transition-all"
            >
              {accionGuardando === "guardar" ? (
                <>
                  <svg
                    className="animate-spin w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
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
                  Guardando...
                </>
              ) : (
                <>Guardar</>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => guardar(e, true)}
              disabled={guardando}
              title="Valida que ya esté todo y lo marca como completo"
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1447e6] hover:bg-[#0f36b3] text-white text-sm font-bold disabled:opacity-50 transition-all"
            >
              {accionGuardando === "completar" ? (
                <>
                  <svg
                    className="animate-spin w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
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
                  Completando...
                </>
              ) : (
                <>Completar</>
              )}
            </button>
          </div>
        </form>
      </div>
      <FotosCarrusel
        paths={form.fotos_path}
        open={carruselFotosAbierto}
        onClose={() => setCarruselFotosAbierto(false)}
        onEliminar={handleEliminarFoto}
      />
    </div>
  );
}
