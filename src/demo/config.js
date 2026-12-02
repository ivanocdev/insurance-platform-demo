import { seed, relations } from "./seed";
import { rpc, functions } from "./rpc";

/** Everything the in-memory demo database needs to behave like the real one. */
export const demoConfig = {
  seed,
  relations,
  rpc,
  functions,
  storageKey: "amparo-demo-v1",
  // Columns that Postgres fills with defaults on insert.
  defaults: {
    clientes: () => ({ activo: true }),
    polizas: () => ({ estatus: "VIGENTE" }),
    pagos: () => ({ estatus: "PENDIENTE", descargado: false }),
    siniestros: () => ({ estatus: "Reportado" }),
    usuarios: () => ({ activo: true }),
    vendedores: () => ({ activo: true }),
  },
};
