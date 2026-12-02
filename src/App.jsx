// ============================================================
// src/App.jsx
// Ruta raíz: página de inicio (selector de aseguradora)
// Todas las rutas de AURA bajo /aura/
// ============================================================
import { useState, useEffect, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { getState, subscribe } from "./auth.js";

// ── Páginas públicas ──────────────────────────────────────────
// Cargadas de inmediato: son la puerta de entrada de la app.
import PaginaLanding from "./pages/PaginaLanding";
import Login from "./pages/Login";
import PaginaEnConstruccion from "./pages/PaginaEnConstruccion";

// ── Todo lo demás se carga bajo demanda (code-splitting) ───────
// Antes App.jsx importaba estáticamente TODAS las páginas de TODOS
// los roles, generando un único bundle de ~3.7MB descargado en cada
// carga/refresh sin importar el rol del usuario.
const PaginaInicio = lazy(() => import("./pages/PaginaInicio"));
const AppLayout = lazy(() => import("./layouts/AppLayout"));
const AmparoLayout = lazy(() => import("./layouts/AmparoLayout"));

// ── DEV — eliminar antes de producción ────────────────────────
const PDFPreview = lazy(() => import("./pages/PDFPreview"));
const ReciboPreview = lazy(() => import("./pages/ReciboPreview"));
const PaseTallerPreview = lazy(() => import("./pages/PaseTallerPreview"));
const PaseMedicoPreview = lazy(() => import("./pages/PaseMedicoPreview"));
const DeclaracionPreview = lazy(() => import("./pages/DeclaracionPreview"));
const CortePreview = lazy(() => import("./pages/CortePreview"));
const ComisionesPreview = lazy(() => import("./pages/ComisionesPreview"));

// ── Verificación pública de pólizas ──────────────────────────
const VerificarPoliza = lazy(() => import("./pages/VerificarPoliza"));

// ── OPERADOR ──────────────────────────────────────────────────
const OperadorDashboard = lazy(
  () => import("./pages/operador/OperadorDashboard"),
);
const OperadorClientes = lazy(() => import("./pages/operador/Clientes"));
const OperadorPolizas = lazy(() => import("./pages/operador/Polizas"));
const OperadorVendedores = lazy(() =>
  import("./pages/operador/Vendedores").then((m) => ({
    default: m.Vendedores,
  })),
);
const CorteOperador = lazy(() => import("./features/corte/CorteOperador"));
const CorteAnalista = lazy(() => import("./features/corte/CorteAnalista"));
const CorteVistaAdmin = lazy(() => import("./features/corte/CorteVistaAdmin"));
const CorteHistorial = lazy(() => import("./features/corte/CorteHistorial"));
const PagosOperador = lazy(() => import("./features/pagos/PagosOperador"));
const PagosAnalista = lazy(() => import("./features/pagos/PagosAnalista"));
const PoliciasDia = lazy(() => import("./features/amparo/PoliciasDia"));
const Comisiones = lazy(() => import("./features/amparo/Comisiones"));
const ReporteComisiones = lazy(
  () => import("./features/amparo/ReporteComisiones"),
);
const ConfiguracionComisiones = lazy(
  () => import("./features/amparo/ConfiguracionComisiones"),
);

// ── VENCIMIENTOS (compartido: administración, analista, operador) ─────
const Vencimientos = lazy(() => import("./features/vencimientos/Vencimientos"));

// ── ANALISTA ──────────────────────────────────────────────────
const AnalistaDashboard = lazy(
  () => import("./pages/analista/AnalistaDashboard"),
);
const AnalistaPolizas = lazy(() => import("./pages/analista/AnalistaPolizas"));
const AnalistaRenovaciones = lazy(
  () => import("./pages/analista/AnalistaRenovaciones"),
);
const AnalistaPagos = lazy(() => import("./pages/analista/AnalistaPagos"));
const AnalistaReportes = lazy(
  () => import("./pages/analista/AnalistaReportes"),
);
const OperadorPagos = lazy(() => import("./pages/operador/Pagos"));
const SeguimientoRenovaciones = lazy(
  () => import("./pages/operador/SeguimientoRenovaciones"),
);

// ── ADMINISTRACIÓN ────────────────────────────────────────────
const AdminDashboard = lazy(
  () => import("./pages/administracion/AdminDashboard"),
);
const AdminPolizas = lazy(() => import("./pages/administracion/AdminPolizas"));
const AdminPagos = lazy(() => import("./pages/administracion/AdminPagos"));
const AdminUsuarios = lazy(
  () => import("./pages/administracion/AdminUsuarios"),
);
const AdminConfiguracion = lazy(
  () => import("./pages/administracion/AdminConfiguracion"),
);
const AdminEstadoCuenta = lazy(
  () => import("./pages/administracion/EstadoDeCuenta"),
);
const AdminFormatos = lazy(
  () => import("./pages/administracion/AdminFormatos"),
);
const AdminServicios = lazy(
  () => import("./pages/administracion/AdminServicios"),
);

// ── CABINERO SINIESTROS ───────────────────────────────────────
const CabineroDashboard = lazy(
  () => import("./pages/cabinero/CabineroDashboard"),
);
const Siniestros = lazy(() => import("./pages/cabinero/Siniestros.jsx"));
const SiniestroNuevo = lazy(
  () => import("./pages/cabinero/SiniestroNuevo.jsx"),
);
const CabineroPolizas = lazy(
  () => import("./pages/cabinero/CabineroPolizas.jsx"),
);

// ── AJUSTADOR ─────────────────────────────────────────────────
const AjustadorSiniestros = lazy(
  () => import("./pages/ajustador/AjustadorSiniestros"),
);

// ── SUPERVISOR SINIESTROS ─────────────────────────────────────
const SupervisorDashboard = lazy(
  () => import("./pages/supervisor/SupervisorDashboard"),
);
const SupervisorSiniestros = lazy(
  () => import("./pages/supervisor/SupervisorSiniestros"),
);
const SupervisorAjustadores = lazy(
  () => import("./pages/supervisor/SupervisorAjustadores"),
);
const SupervisorReportes = lazy(
  () => import("./pages/supervisor/SupervisorReportes"),
);
const SupervisorCostos = lazy(
  () => import("./features/supervisor/SupervisorCostos"),
);

// ── VENTAS ────────────────────────────────────────────────────
const VentasDashboard = lazy(() => import("./pages/ventas/VentasDashboard"));
const VentasMetas = lazy(() => import("./pages/ventas/VentasMetas"));
const VentasReportes = lazy(() => import("./pages/ventas/VentasReportes"));
const VentasVendedores = lazy(() => import("./pages/ventas/VentasVendedores"));
const VentasCotizaciones = lazy(
  () => import("./pages/ventas/VentasCotizaciones"),
);

// ── Rutas permitidas por rol (todas bajo /aura/) ─────────────
const RUTAS_POR_ROL = {
  OPERADOR: [
    "/aura/dashboard",
    "/aura/clientes",
    "/aura/polizas",
    "/aura/cotizaciones",
    "/aura/cotizaciones/nueva",
    "/aura/vendedores",
    "/aura/pagos",
    "/aura/vencimientos",
    "/aura/seguimiento-renovaciones",
  ],
  ANALISTA: [
    "/aura/dashboard",
    "/aura/polizas",
    "/aura/pagos",
    "/aura/reportes",
    "/aura/vencimientos",
    "/aura/renovaciones",
  ],
  ADMINISTRACION: [
    "/aura/dashboard",
    "/aura/polizas",
    "/aura/pagos",
    "/aura/usuarios",
    "/aura/configuracion",
    "/aura/reportes",
    "/aura/clientes",
    "/aura/vendedores",
    "/aura/estado-cuenta",
    "/aura/formatos",
    "/aura/vencimientos",
    "/aura/servicios",
  ],
  CABINERO_SINIESTROS: [
    "/aura/dashboard",
    "/aura/siniestros",
    "/aura/siniestros/nuevo",
    "/aura/polizas",
  ],
  AJUSTADOR: ["/aura/dashboard", "/aura/siniestros"],
  SUPERVISOR_SINIESTROS: [
    "/aura/dashboard",
    "/aura/siniestros",
    "/aura/costos-siniestros",
    "/aura/ajustadores",
    "/aura/reportes-siniestros",
  ],
  VENTAS: [
    "/aura/dashboard",
    "/aura/ventas-metas",
    "/aura/ventas-reportes",
    "/aura/ventas-vendedores",
    "/aura/ventas-cotizaciones",
  ],
};

function RutaProtegida({ rolNombre, path, children }) {
  const permitidas = RUTAS_POR_ROL[rolNombre] || [];
  const ok = permitidas.some((r) => path === r || path.startsWith(r + "/"));
  return ok ? children : <Navigate to="/aura/dashboard" replace />;
}

function useAuthState() {
  const [state, setState] = useState(getState);
  useEffect(() => {
    const unsub = subscribe(() => setState({ ...getState() }));
    return unsub;
  }, []);
  return state;
}

function Spinner() {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-white">
      <svg
        className="animate-spin h-8 w-8 text-[#13193a]"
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
    </div>
  );
}

function SinPerfil({ error }) {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-[#13193a]">
      <div className="bg-white rounded-2xl shadow-xl px-10 py-8 text-center max-w-sm w-full">
        <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center mx-auto mb-4">
          <svg
            className="w-6 h-6 text-amber-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m9.303 3.376c.866 1.5-.217 3.374-1.948 3.374H4.645c-1.73 0-2.813-1.874-1.948-3.374l7.048-12.14c.866-1.5 3.032-1.5 3.898 0l7.048 12.14zM12 15.75h.007v.008H12v-.008z"
            />
          </svg>
        </div>
        <h2 className="text-lg font-semibold text-[#13193a] mb-1">
          {error === "error-bd" ? "Error de conexión" : "Sin perfil asignado"}
        </h2>
        <p className="text-gray-500 text-sm mb-4">
          {error === "error-bd"
            ? "No se pudo conectar con la base de datos."
            : "Tu cuenta no tiene un perfil configurado. Contacta al administrador."}
        </p>
        <button
          onClick={() => {
            import("./auth.js").then((m) => m.logout());
          }}
          className="w-full py-2.5 rounded-xl bg-[#13193a] text-white text-sm font-medium hover:bg-[#1e2a50] transition-all"
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}

// ── Route Wrappers por rol ────────────────────────────────────

// Pantallas AMPARO (pólizas del día, corte, pagos, comisiones) reservadas
// al operador ENCARGADO de la oficina. El resto de operadores solo conserva
// "Accesos"; los demás roles (analista/admin) pasan como antes.
function SoloEncargadoAmparo({ rolNombre, usuario, children }) {
  if (rolNombre === "OPERADOR" && !usuario?.encargado_oficina) {
    return <Navigate to="/accesos" replace />;
  }
  return children;
}

function DashboardRoute({ rolNombre, usuario }) {
  switch (rolNombre) {
    case "OPERADOR":
      return <OperadorDashboard usuario={usuario} />;
    case "ANALISTA":
      return <AnalistaDashboard usuario={usuario} />;
    case "ADMINISTRACION":
      return <AdminDashboard usuario={usuario} />;
    case "CABINERO_SINIESTROS":
      return <CabineroDashboard usuario={usuario} />;
    case "AJUSTADOR":
      return <AjustadorSiniestros />;
    case "SUPERVISOR_SINIESTROS":
      return <SupervisorDashboard usuario={usuario} />;
    case "VENTAS":
      return <VentasDashboard usuario={usuario} />;
    default:
      return <PaginaEnConstruccion titulo="Dashboard" />;
  }
}

function PolizasRoute({ rolNombre, usuario }) {
  switch (rolNombre) {
    case "OPERADOR":
      return <OperadorPolizas usuario={usuario} />;
    case "ANALISTA":
      return <AnalistaPolizas />;
    case "ADMINISTRACION":
      return <AdminPolizas />;
    case "CABINERO_SINIESTROS":
      return <CabineroPolizas />;
    default:
      return <PaginaEnConstruccion titulo="Pólizas" />;
  }
}

function ClientesRoute({ rolNombre, usuario }) {
  if (rolNombre === "OPERADOR" || rolNombre === "ADMINISTRACION")
    return <OperadorClientes usuario={usuario} />;
  return <PaginaEnConstruccion titulo="Clientes" />;
}

function VendedoresRoute({ rolNombre, usuario }) {
  if (rolNombre === "OPERADOR" || rolNombre === "ADMINISTRACION")
    return <OperadorVendedores usuario={usuario} />;
  return <PaginaEnConstruccion titulo="Vendedores" />;
}

function PagosRoute({ rolNombre, usuario }) {
  switch (rolNombre) {
    case "OPERADOR":
      return <OperadorPagos usuario={usuario} />;
    case "ANALISTA":
      return <AnalistaPagos usuario={usuario} />;
    case "ADMINISTRACION":
      return <AdminPagos usuario={usuario} />;
    default:
      return <PaginaEnConstruccion titulo="Pagos" />;
  }
}

function ReportesRoute() {
  return <PaginaEnConstruccion titulo="Reportes" icono="reportes" />;
}

function VencimientosRoute({ rolNombre, usuario }) {
  switch (rolNombre) {
    case "OPERADOR":
      return <Vencimientos usuario={usuario} soloOficina />;
    case "ANALISTA":
    case "ADMINISTRACION":
      return <Vencimientos usuario={usuario} />;
    default:
      return <PaginaEnConstruccion titulo="Vencimientos" />;
  }
}

function SiniestrosRoute({ rolNombre, usuario }) {
  switch (rolNombre) {
    case "CABINERO_SINIESTROS":
      return <Siniestros usuario={usuario} />;
    case "AJUSTADOR":
      return <AjustadorSiniestros />;
    case "SUPERVISOR_SINIESTROS":
      return <SupervisorSiniestros />;
    default:
      return <Navigate to="/aura/dashboard" replace />;
  }
}

// ── App ───────────────────────────────────────────────────────
export default function App() {
  const { session, usuario, rolNombre, error } = useAuthState();

  if (session === undefined) return <Spinner />;
  if (session && error) return <SinPerfil error={error} />;

  return (
    <BrowserRouter>
      <Suspense fallback={<Spinner />}>
        <Routes>
          {/* ── Landing corporativa AMPARO ── */}
          <Route path="/" element={<PaginaLanding />} />

          {/* ── DEV ── */}
          <Route path="/aura/pdf-preview" element={<PDFPreview />} />
          <Route path="/aura/recibo-preview" element={<ReciboPreview />} />
          <Route
            path="/aura/pase-taller-preview"
            element={<PaseTallerPreview />}
          />
          <Route
            path="/aura/pase-medico-preview"
            element={<PaseMedicoPreview />}
          />
          <Route
            path="/aura/declaracion-preview"
            element={<DeclaracionPreview />}
          />
          <Route path="/aura/corte-preview" element={<CortePreview />} />
          <Route
            path="/aura/comisiones-preview"
            element={<ComisionesPreview />}
          />

          {/* ── Verificación pública de pólizas ── */}
          <Route
            path="/aura/verificar/:constancia"
            element={<VerificarPoliza />}
          />

          {/* ── Área AMPARO con sidebar (accesos + pólizas + cortes) ──
              Sin sesión → login (antes seguía mostrando la pantalla con
              usuario null y las consultas salían como anónimo). */}
          <Route
            element={
              !session ? (
                <Navigate to="/login" replace />
              ) : !rolNombre ? (
                <Spinner />
              ) : (
                <AmparoLayout />
              )
            }
          >
            <Route
              path="/accesos"
              element={
                ["AJUSTADOR", "SUPERVISOR_SINIESTROS"].includes(rolNombre) ? (
                  <Navigate to="/aura/dashboard" replace />
                ) : (
                  <PaginaInicio />
                )
              }
            />
            <Route
              path="/polizas"
              element={
                <SoloEncargadoAmparo rolNombre={rolNombre} usuario={usuario}>
                  <PoliciasDia usuario={usuario} />
                </SoloEncargadoAmparo>
              }
            />
            <Route
              path="/corte"
              element={
                <SoloEncargadoAmparo rolNombre={rolNombre} usuario={usuario}>
                  <CorteOperador usuario={usuario} />
                </SoloEncargadoAmparo>
              }
            />
            <Route
              path="/corte/analista"
              element={<CorteAnalista usuario={usuario} />}
            />
            {/* Corte completo de una oficina, solo lectura (desde Revisión de corte). */}
            <Route
              path="/corte/ver"
              element={
                ["ADMINISTRACION", "ANALISTA"].includes(rolNombre) ? (
                  <CorteVistaAdmin />
                ) : (
                  <Navigate to="/corte" replace />
                )
              }
            />
            <Route
              path="/corte/historial"
              element={
                <SoloEncargadoAmparo rolNombre={rolNombre} usuario={usuario}>
                  <CorteHistorial usuario={usuario} />
                </SoloEncargadoAmparo>
              }
            />
            <Route
              path="/pagos"
              element={
                <SoloEncargadoAmparo rolNombre={rolNombre} usuario={usuario}>
                  <PagosOperador usuario={usuario} />
                </SoloEncargadoAmparo>
              }
            />
            <Route
              path="/pagos/analista"
              element={<PagosAnalista usuario={usuario} />}
            />
            <Route
              path="/comisiones"
              element={
                <SoloEncargadoAmparo rolNombre={rolNombre} usuario={usuario}>
                  <Comisiones usuario={usuario} />
                </SoloEncargadoAmparo>
              }
            />
            <Route
              path="/comisiones/configuracion"
              element={
                rolNombre === "ADMINISTRACION" ? (
                  <ConfiguracionComisiones />
                ) : (
                  <Navigate to="/accesos" replace />
                )
              }
            />
            <Route
              path="/comisiones/reporte"
              element={
                rolNombre === "ADMINISTRACION" ? (
                  <ReporteComisiones />
                ) : (
                  <Navigate to="/accesos" replace />
                )
              }
            />
          </Route>

          {/* ── Login unificado ── */}
          <Route
            path="/login"
            element={
              session && rolNombre ? (
                <Navigate
                  to={
                    [
                      "CABINERO_SINIESTROS",
                      "AJUSTADOR",
                      "ANALISTA",
                      "SUPERVISOR_SINIESTROS",
                    ].includes(rolNombre)
                      ? "/aura/dashboard"
                      : "/accesos"
                  }
                  replace
                />
              ) : (
                <Login />
              )
            }
          />
          {/* Compatibilidad con ruta antigua */}
          <Route
            path="/aura/login"
            element={<Navigate to="/login" replace />}
          />

          {/* ── App autenticada (todas bajo /aura/) ── */}
          {session && rolNombre ? (
            <Route
              element={<AppLayout usuario={usuario} rolNombre={rolNombre} />}
            >
              <Route
                path="/aura/dashboard"
                element={
                  <DashboardRoute rolNombre={rolNombre} usuario={usuario} />
                }
              />

              {/* Pólizas */}
              <Route
                path="/aura/polizas"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/polizas">
                    <PolizasRoute rolNombre={rolNombre} usuario={usuario} />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/cotizaciones"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/cotizaciones"
                  >
                    <OperadorPolizas usuario={usuario} />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/cotizaciones/nueva"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/cotizaciones/nueva"
                  >
                    <OperadorPolizas usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Clientes */}
              <Route
                path="/aura/clientes"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/clientes">
                    <ClientesRoute rolNombre={rolNombre} usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Vendedores */}
              <Route
                path="/aura/vendedores"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/vendedores">
                    <VendedoresRoute rolNombre={rolNombre} usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Pagos */}
              <Route
                path="/aura/pagos"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/pagos">
                    <PagosRoute rolNombre={rolNombre} usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Reportes */}
              <Route
                path="/aura/reportes"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/reportes">
                    <ReportesRoute rolNombre={rolNombre} />
                  </RutaProtegida>
                }
              />

              {/* Vencimientos */}
              <Route
                path="/aura/vencimientos"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/vencimientos"
                  >
                    <VencimientosRoute
                      rolNombre={rolNombre}
                      usuario={usuario}
                    />
                  </RutaProtegida>
                }
              />

              {/* Seguimiento de renovaciones (operadora) */}
              <Route
                path="/aura/seguimiento-renovaciones"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/seguimiento-renovaciones"
                  >
                    <SeguimientoRenovaciones usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Renovaciones (analista) */}
              <Route
                path="/aura/renovaciones"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/renovaciones"
                  >
                    <AnalistaRenovaciones usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Usuarios (admin) */}
              <Route
                path="/aura/usuarios"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/usuarios">
                    <AdminUsuarios />
                  </RutaProtegida>
                }
              />

              {/* Configuración de precios (admin) */}
              <Route
                path="/aura/configuracion"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/configuracion"
                  >
                    <AdminConfiguracion usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Estado de cuenta (admin) */}
              <Route
                path="/aura/estado-cuenta"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/estado-cuenta"
                  >
                    <AdminEstadoCuenta />
                  </RutaProtegida>
                }
              />

              {/* Formatos y pases (admin) */}
              <Route
                path="/aura/formatos"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/formatos">
                    <AdminFormatos />
                  </RutaProtegida>
                }
              />

              {/* Directorio de servicios/proveedores (admin) */}
              <Route
                path="/aura/servicios"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/servicios">
                    <AdminServicios />
                  </RutaProtegida>
                }
              />

              {/* Siniestros */}
              <Route
                path="/aura/siniestros"
                element={
                  <RutaProtegida rolNombre={rolNombre} path="/aura/siniestros">
                    <SiniestrosRoute rolNombre={rolNombre} usuario={usuario} />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/siniestros/nuevo"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/siniestros/nuevo"
                  >
                    <SiniestroNuevo usuario={usuario} />
                  </RutaProtegida>
                }
              />

              {/* Supervisor — Costos */}
              <Route
                path="/aura/costos-siniestros"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/costos-siniestros"
                  >
                    <SupervisorCostos />
                  </RutaProtegida>
                }
              />

              {/* Supervisor */}
              <Route
                path="/aura/ajustadores"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/ajustadores"
                  >
                    <SupervisorAjustadores />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/reportes-siniestros"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/reportes-siniestros"
                  >
                    <SupervisorReportes />
                  </RutaProtegida>
                }
              />

              {/* Ventas */}
              <Route
                path="/aura/ventas-metas"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/ventas-metas"
                  >
                    <VentasMetas />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/ventas-reportes"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/ventas-reportes"
                  >
                    <VentasReportes />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/ventas-vendedores"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/ventas-vendedores"
                  >
                    <VentasVendedores />
                  </RutaProtegida>
                }
              />
              <Route
                path="/aura/ventas-cotizaciones"
                element={
                  <RutaProtegida
                    rolNombre={rolNombre}
                    path="/aura/ventas-cotizaciones"
                  >
                    <VentasCotizaciones />
                  </RutaProtegida>
                }
              />

              {/* Fallback dentro de /aura/ → dashboard */}
              <Route
                path="/aura/*"
                element={<Navigate to="/aura/dashboard" replace />}
              />
            </Route>
          ) : (
            <>
              {/* Si no autenticado y va a /aura/ → login */}
              <Route
                path="/aura/*"
                element={<Navigate to="/login" replace />}
              />
            </>
          )}

          {/* Cualquier otra ruta → página de inicio */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
