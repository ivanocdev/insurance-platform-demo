<h1 align="center">Amparo</h1>

<p align="center">
  Plataforma web para una agencia de seguros de auto: emisión de pólizas, cobranza en parcialidades, comisiones, cortes de caja por oficina y atención de siniestros con ajustadores en campo.
</p>

<p align="center">
  <img alt="CI" src="https://github.com/ivanocdev/insurance-platform-demo/actions/workflows/ci.yml/badge.svg" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61dafb" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646cff" />
  <img alt="Tailwind" src="https://img.shields.io/badge/Tailwind-4-38bdf8" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ecf8e" />
</p>

![Dashboard](docs/dashboard.png)

## ¿Qué problema resuelve?

La agencia vende seguros de auto (sobre todo a taxistas y conductores de plataformas) en varias oficinas. Vende su propia póliza (**Aura**) y también la de otras aseguradoras. Antes, cada oficina llevaba Excel, recibos en papel y un grupo de WhatsApp para los choques. Amparo junta todo en un sistema con **7 roles**, cada uno con sus pantallas:

| Rol | Qué hace en el sistema |
| --- | --- |
| **Operador** (por oficina) | Cotiza y emite pólizas, cobra parcialidades, imprime recibos y hace su corte de caja. |
| **Analista** | Revisa cortes y pagos de todas las oficinas, y valida comprobantes. |
| **Administración** | Ve todo: producción por oficina, cobranza, comisiones, usuarios, coberturas y configuración. |
| **Cabina** | Recibe el reporte de un siniestro, busca la póliza y asigna un ajustador. |
| **Ajustador** | Desde el celular: llega al lugar, captura daños sobre un modelo del vehículo, toma evidencias y genera pases a taller o médicos. |
| **Supervisor de siniestros** | Reasigna casos, controla costos y ve los reportes. |
| **Ventas** | Da seguimiento a cotizaciones, metas y rendimiento de vendedores. |

Además, cualquier persona puede **verificar una póliza** escaneando el QR impreso en ella.

## Demo

> Corre completa en el navegador con **datos ficticios** (clientes, placas, pólizas y siniestros inventados). No necesita servidor; lo que cambies se guarda solo en tu navegador.

En el login hay un botón por rol. Recomendado: **Administración** para ver el panorama, **Operador** para emitir una póliza y **Ajustador** para el flujo de campo.

| Pólizas | Ajustador en campo | Siniestros |
| --- | --- | --- |
| ![Pólizas](docs/polizas.png) | ![Ajustador](docs/ajustador.png) | ![Siniestros](docs/siniestros.png) |

## Stack

| Capa | Tecnología | Por qué |
| --- | --- | --- |
| UI | React 19, React Router 7, Tailwind CSS 4 | Interfaz densa para oficina y versión móvil para campo con el mismo código. |
| Datos | Supabase: Postgres con RLS, Auth, Storage, Edge Functions | Permisos por rol en la base de datos, archivos de evidencia y funciones con service role. |
| Documentos | @react-pdf/renderer, SheetJS | Pólizas, recibos, pases médicos y de taller, reportes en Excel. |
| Campo | Konva (croquis y daños), Spline 3D, geolocalización | El ajustador marca daños sobre el vehículo y registra su llegada con GPS. |
| Calidad | Vitest, ESLint, GitHub Actions | Lint, tests y build en cada push. |

## Arquitectura

```
src/
├── App.jsx              # Rutas por rol
├── auth.js              # Sesión y perfil fuera de React (singleton con suscriptores)
├── supabaseClient.js    # Cliente: Supabase con credenciales o base demo en memoria
├── features/            # Un módulo por rol / dominio
│   ├── operador/  analista/  administracion/  ventas/
│   ├── cabinero/  ajustador/  supervisor/
│   ├── pagos/  corte/  comisiones/  amparo/   # otras aseguradoras
├── services/            # Acceso a datos por dominio (pólizas, pagos, siniestros...)
├── components/pdf/      # Documentos imprimibles
├── demo/                # Datos ficticios y funciones SQL simuladas
└── utils/
supabase/functions/      # Edge Functions (cambio de contraseña, llamada al ajustador)
```

**Decisiones importantes**

- **Los permisos viven en la base de datos.** Los datos se protegen con RLS en Postgres; la UI solo oculta lo que cada rol no usa, pero la barrera real es la base. Si la sesión expira, el cliente lo detecta y pide volver a entrar en lugar de mostrar datos vacíos.
- **Operaciones sensibles en funciones del servidor.** Cancelar pólizas, liberar adeudos o generar folios consecutivos se hace en funciones de Postgres para que sean atómicas y no se dupliquen folios entre oficinas.
- **Las contraseñas solo existen en Supabase Auth.** Un administrador puede cambiarlas mediante una Edge Function que verifica su rol, pero nunca se guardan ni se muestran en tablas de la aplicación.
- **Estatus calculado, no guardado.** "Vigente / por vencer / vencida" se calcula con la fecha de fin, así nunca queda desactualizado; solo los estatus definitivos (cancelada, anulada) se guardan.
- **Modo demo sin backend.** `supabaseClient.js` usa una base en memoria compatible con la API de `supabase-js` (filtros, relaciones, auth, storage y RPC) cuando no hay credenciales, así que la demo ejecuta el mismo código que producción.

## Correr el proyecto

Requisitos: Node 22 y pnpm.

```bash
pnpm install
pnpm dev          # modo demo
pnpm test
pnpm lint
pnpm build
```

Para conectarlo a un proyecto de Supabase, copia `.env.example` a `.env` y llena las variables.

## Deploy

Incluye `vercel.json` y `public/_headers` y `public/_redirects` (Netlify), con rutas de SPA, headers de seguridad y caché de assets.

## Deuda técnica

ESLint marca como advertencias las reglas del React Compiler (`react-hooks` v7), por ejemplo componentes declarados dentro de otros componentes. El código es anterior a esas reglas y se está migrando por módulo; el CI falla con cualquier error, pero no con esas advertencias.

## Autor

**Angel Iván Ortega Chavarría** · [ivx](https://github.com/ivanocdev)

Análisis con el cliente, modelo de datos, frontend, funciones de base de datos y documentos.
