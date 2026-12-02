import { createClient } from "@supabase/supabase-js";
import { createDemoClient } from "./demo/demo-db";
import { demoConfig } from "./demo/config";

// Credentials come from the environment (never hardcoded). Without them the
// app runs on the in-memory demo database with fictional data.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? "";
export const isDemo = !(SUPABASE_URL && SUPABASE_ANON_KEY);

// ── Guardia de sesión ──────────────────────────────────────
// Si supabase-js no logra refrescar el token (p. ej. la compu despertó y
// la red aún no regresa), NO avisa: manda la consulta con la anon key.
// La RLS entonces regresa 0 filas y salen errores confusos como
// "Cannot coerce the result to a single JSON object". Este fetch detecta
// ese caso mientras hay alguien logueado: reintenta conseguir el token y,
// si la sesión de verdad ya no existe, la cierra y manda al login.
// auth.js registra aquí sus funciones (evita el import circular).
let guard = null; // { activa(): bool, recuperarToken(): Promise<string|null>, perdida(): void }
export function registrarGuardSesion(g) {
  guard = g;
}

async function fetchConGuard(input, init = {}) {
  const url = input instanceof Request ? input.url : String(input);
  // Las llamadas de auth (/auth/v1) pasan directo: las usa el propio refresh.
  const esDatos = url.startsWith(SUPABASE_URL) && !url.includes("/auth/v1/");

  if (esDatos && guard?.activa()) {
    const headers = new Headers(init.headers);
    if (headers.get("Authorization") === `Bearer ${SUPABASE_ANON_KEY}`) {
      const token = await guard.recuperarToken();
      if (!token) {
        // Sigue activa = solo falló la red; si no, ya se mandó al login.
        throw new Error(
          guard.activa()
            ? "Sin conexión con el servidor. Revisa tu internet e intenta de nuevo."
            : "Tu sesión expiró. Inicia sesión de nuevo.",
        );
      }
      headers.set("Authorization", `Bearer ${token}`);
      init = { ...init, headers };
    }
  }

  const res = await fetch(input, init);
  // PostgREST responde 401 solo por problemas del JWT (expirado/revocado).
  if (res.status === 401 && url.includes("/rest/v1/") && guard?.activa()) {
    guard.perdida();
  }
  return res;
}

const realClient = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    // La sesión vive en localStorage y se refresca sola: dura hasta que el
    // usuario cierre sesión (salvo límites configurados en el dashboard).
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
  global: { fetch: fetchConGuard },
});

export const supabase = isDemo ? createDemoClient(demoConfig) : realClient();

/**
 * Auth client that doesn't touch the current session. Used by admins to create
 * accounts or to re-check their own password before changing it.
 */
export function createIsolatedAuthClient() {
  if (!isDemo) {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  const users = () => supabase.store.rows("auth_users");
  return {
    auth: {
      signUp: (credentials) => supabase.auth.signUp(credentials),
      async signInWithPassword({ email, password }) {
        const ok = users().some((u) => u.email === email && u.password === password);
        return ok
          ? { data: { user: { email } }, error: null }
          : { data: { user: null }, error: { message: "Invalid login credentials" } };
      },
    },
  };
}
