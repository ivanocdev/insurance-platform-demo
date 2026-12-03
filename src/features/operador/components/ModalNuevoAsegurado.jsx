import { useState, useCallback } from "react";
import { crearCliente } from "../../../services/clientes";
import DireccionFields from "./DireccionFields";

const EMPTY = {
  nombre: "",
  apellido1: "",
  apellido2: "",
  rfc: "",
  curp: "",
  telefono: "",
  email: "",
  cp: "",
  estado: "",
  municipio: "",
  colonia: "",
  calle: "",
  numeroExt: "",
  numeroInt: "",
};

function Campo({ label, value, onChange, placeholder, type = "text", req }) {
  return (
    <div>
      <label className="block text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">
        {label}
        {req && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      <input
        type={type}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-700 placeholder-gray-300 focus:outline-none focus:ring-2 focus:ring-[#13193a]/15 focus:border-[#13193a] transition-all"
      />
    </div>
  );
}

export default function ModalNuevoAsegurado({ onClose, onGuardar, usuarioId }) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleDireccion = useCallback((key, val) => setF(key, val), []);

  const canSave = !!(
    form.nombre && form.apellido1 && form.apellido2 &&
    form.rfc && form.curp &&
    form.cp && form.estado && form.municipio && form.colonia && form.calle && form.numeroExt
  );

  const guardar = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const cliente = await crearCliente(form, usuarioId);
      onGuardar({ ...cliente, polizasCount: 0 });
    } catch (e) {
      alert("Error al registrar asegurado: " + e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto"
      style={{
        backdropFilter: "blur(8px)",
        backgroundColor: "rgba(10,15,40,0.5)",
      }}
      onClick={onClose}
    >
      <div className="min-h-full flex items-center justify-center p-4">
        <div
          className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl lg:max-w-4xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
            <div>
              <h2 className="text-base font-bold text-[#13193a]">
                Nuevo asegurado
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Registra un nuevo asegurado
              </p>
            </div>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-xl hover:bg-gray-100 flex items-center justify-center text-gray-400"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>

          <div className="p-6 space-y-6">
            <div>
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                Datos personales
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Campo
                  label="Nombre(s)"
                  value={form.nombre}
                  onChange={(v) => setF("nombre", v)}
                  placeholder="Nombre(s)"
                  req
                />
                <Campo
                  label="Apellido paterno"
                  value={form.apellido1}
                  onChange={(v) => setF("apellido1", v)}
                  placeholder="Apellido paterno"
                  req
                />
                <Campo
                  label="Apellido materno"
                  value={form.apellido2}
                  onChange={(v) => setF("apellido2", v)}
                  placeholder="Apellido materno"
                  req
                />
                <Campo
                  label="Teléfono"
                  type="tel"
                  value={form.telefono}
                  onChange={(v) => setF("telefono", v)}
                  placeholder="55 0000 0000"
                />
                <Campo
                  label="RFC"
                  value={form.rfc}
                  onChange={(v) => setF("rfc", v.toUpperCase())}
                  placeholder="RFC con homoclave"
                  req
                />
                <Campo
                  label="CURP"
                  value={form.curp}
                  onChange={(v) => setF("curp", v.toUpperCase())}
                  placeholder="CURP"
                  req
                />
                <div className="sm:col-span-2">
                  <Campo
                    label="Correo electrónico"
                    type="email"
                    value={form.email}
                    onChange={(v) => setF("email", v)}
                    placeholder="correo@ejemplo.com"
                  />
                </div>
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mb-3">
                Domicilio
              </p>
              <DireccionFields
                values={{
                  cp: form.cp,
                  estado: form.estado,
                  municipio: form.municipio,
                  colonia: form.colonia,
                  calle: form.calle,
                  numeroExt: form.numeroExt,
                  numeroInt: form.numeroInt,
                }}
                onChange={handleDireccion}
                req
                columnas={4}
              />
            </div>

          </div>

          <div className="flex flex-wrap items-center gap-3 px-6 pb-6">
            <p className="w-full sm:w-auto sm:mr-auto text-xs text-gray-400">
              <span className="text-red-400 font-bold">*</span> Campos obligatorios
            </p>
            <button
              onClick={onClose}
              className="flex-1 sm:flex-none sm:px-6 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50"
            >
              Cancelar
            </button>
            <button
              onClick={guardar}
              disabled={!canSave || saving}
              className="flex-1 sm:flex-none sm:px-6 py-2.5 rounded-xl bg-[#13193a] hover:bg-[#1e2a50] text-white text-sm font-bold disabled:opacity-40 transition-all"
            >
              {saving ? "Registrando…" : "Registrar asegurado"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
