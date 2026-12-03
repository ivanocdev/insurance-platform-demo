import { useState, useEffect } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { getState, subscribe, logout } from "../auth.js";
import iconoAura from "../assets/icono_aura.svg";
import { Menu, X } from "lucide-react";

// ── Nav items por rol ──────────────────────────────────────────
const NAV = {
  OPERADOR: [
    {
      label: "Accesos",
      path: "/accesos",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"
          />
        </svg>
      ),
    },
    {
      label: "Pólizas",
      path: "/polizas",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 9v6m3-3H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      ),
    },
    {
      label: "Pagos",
      path: "/pagos",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z"
          />
        </svg>
      ),
    },
    {
      label: "Comisiones",
      path: "/comisiones",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.28 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      ),
    },
    {
      label: "Corte",
      path: "/corte",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 14.25l6-6m4.5-3.493V21.75l-3.75-1.5-3.75 1.5-3.75-1.5-3.75 1.5V4.757c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0111.186 0c1.1.128 1.907 1.077 1.907 2.185z"
          />
        </svg>
      ),
    },
    {
      label: "Historial de cortes",
      path: "/corte/historial",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
      ),
    },
  ],
  ANALISTA: [
    {
      label: "Accesos",
      path: "/accesos",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z"
          />
        </svg>
      ),
    },
    {
      label: "Revisión de corte",
      path: "/corte/analista",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.641 0-8.573-3.007-9.963-7.178z"
          />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
          />
        </svg>
      ),
    },
    {
      label: "Revisión de pagos",
      path: "/pagos/analista",
      icon: (
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z"
          />
        </svg>
      ),
    },
  ],
};

NAV.ADMINISTRACION = [
  ...NAV.ANALISTA,
  {
    label: "Reporte de comisiones",
    path: "/comisiones/reporte",
    icon: NAV.OPERADOR.find((i) => i.path === "/comisiones").icon,
  },
  {
    label: "Config. de comisiones",
    path: "/comisiones/configuracion",
    icon: (
      <svg
        className="w-[18px] h-[18px]"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 5L5 19M6.5 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zm11 11a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />
      </svg>
    ),
  },
];
NAV.CABINERO_SINIESTROS = [NAV.ANALISTA[0]];
NAV.AJUSTADOR = [NAV.ANALISTA[0]];
NAV.SUPERVISOR_SINIESTROS = [NAV.ANALISTA[0]];
NAV.VENTAS = [NAV.ANALISTA[0]];
NAV._default = [NAV.ANALISTA[0]];

const ROL_LABEL = {
  OPERADOR: "Operador",
  ANALISTA: "Analista",
  ADMINISTRACION: "Administración",
  CABINERO_SINIESTROS: "Cabinero",
  AJUSTADOR: "Ajustador",
  SUPERVISOR_SINIESTROS: "Supervisor",
  VENTAS: "Ventas",
};

export default function AmparoLayout() {
  const [auth, setAuth] = useState(getState());
  // En móvil el sidebar es un panel que se abre desde la barra superior
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const unsub = subscribe(() => setAuth({ ...getState() }));
    return unsub;
  }, []);

  const { usuario, rolNombre } = auth;
  // Un operador que NO es el encargado de su oficina ya no participa en
  // AMPARO: solo conserva "Accesos". El corte, pólizas, pagos y
  // comisiones de la oficina los lleva el encargado.
  const navBase = NAV[rolNombre] ?? NAV._default;
  const navItems =
    rolNombre === "OPERADOR" && !usuario?.encargado_oficina
      ? navBase.filter((i) => i.path === "/accesos")
      : navBase;
  const iniciales =
    [usuario?.nombre?.[0], usuario?.apellido?.[0]]
      .filter(Boolean)
      .join("")
      .toUpperCase() || "?";

  return (
    <div className="flex flex-col md:flex-row h-screen bg-gray-50 overflow-hidden">
      {/* ── Barra superior (móvil) ── */}
      <header className="md:hidden flex items-center justify-between h-14 px-4 bg-[#1447e6] shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
            <img src={iconoAura} alt="" className="w-4 h-4 object-contain" />
          </div>
          <p className="text-white font-bold text-sm leading-none tracking-tight">
            AURA
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Abrir menú"
          aria-expanded={menuOpen}
          className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-white active:bg-white/20"
        >
          <Menu className="w-5 h-5" />
        </button>
      </header>

      {menuOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ── Sidebar (fijo en escritorio, panel en móvil) ── */}
      <aside
        className={[
          "bg-[#1447e6] flex flex-col shrink-0",
          "fixed inset-y-0 left-0 z-50 w-64 shadow-2xl transition-transform duration-300",
          "md:static md:w-52 md:shadow-none md:translate-x-0",
          menuOpen ? "translate-x-0" : "-translate-x-full",
        ].join(" ")}
      >
        {/* Logo */}
        <div className="relative flex items-center gap-2.5 px-4 py-5 border-b border-white/10">
          <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
            <img
              src={iconoAura}
              alt="Aura"
              className="w-5 h-5 object-contain"
            />
          </div>
          <div>
            <p className="text-white font-bold text-sm leading-none tracking-tight">
              AURA
            </p>
            <p className="text-white/35 text-[10px] mt-0.5 leading-none">
              Sistema de gestión
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Cerrar menú"
            className="md:hidden absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {navItems.map((item) =>
            item.pronto ? (
              <div
                key={item.label}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-white/25 cursor-not-allowed select-none text-sm"
              >
                <span className="shrink-0 opacity-50">{item.icon}</span>
                <span className="flex-1 truncate">{item.label}</span>
                <span className="text-[9px] font-bold uppercase tracking-wider bg-white/10 text-white/40 px-1.5 py-0.5 rounded-full">
                  Pronto
                </span>
              </div>
            ) : (
              <NavLink
                key={item.label}
                to={item.path}
                end
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  [
                    "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all",
                    isActive
                      ? "bg-white/15 text-white font-semibold"
                      : "text-white/50 hover:bg-white/8 hover:text-white",
                  ].join(" ")
                }
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </NavLink>
            ),
          )}
        </nav>

        {/* Usuario + acciones */}
        <div className="border-t border-white/10 p-3 space-y-1">
          {/* Info usuario */}
          {usuario && (
            <div className="flex items-center gap-2.5 px-2 py-2 mb-1">
              <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center text-white text-[11px] font-bold shrink-0">
                {iniciales}
              </div>
              <div className="min-w-0">
                <p className="text-white/70 text-xs font-semibold truncate leading-none">
                  {[usuario.nombre, usuario.apellido].filter(Boolean).join(" ")}
                </p>
                <p className="text-white/30 text-[10px] mt-0.5 leading-none">
                  {ROL_LABEL[rolNombre] ?? rolNombre ?? "—"}
                </p>
              </div>
            </div>
          )}

          {/* Ir a AURA */}
          <button
            onClick={() => navigate("/aura/dashboard")}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-white/50 hover:bg-white/8 hover:text-white transition-all text-sm"
          >
            <svg
              className="w-[18px] h-[18px] shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0H3"
              />
            </svg>
            <span>Ir a AURA</span>
          </button>

          {/* Cerrar sesión */}
          <button
            onClick={async () => {
              await logout();
              navigate("/");
            }}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-white/50 hover:bg-white/8 hover:text-white transition-all text-sm"
          >
            <svg
              className="w-[18px] h-[18px] shrink-0"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75"
              />
            </svg>
            <span>Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* ── Contenido ── */}
      <main className="flex-1 min-h-0 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
