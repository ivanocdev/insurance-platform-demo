import { describe, it, expect } from "vitest";
import { createDemoClient } from "../demo/demo-db";
import { demoConfig } from "../demo/config";
import { seed } from "../demo/seed";

const db = () => createDemoClient({ ...demoConfig, storageKey: null, latency: [0, 0] });

describe("demo data", () => {
  it("has one sign-in per role and every profile is linked to its auth user", () => {
    const authIds = new Set(seed.auth_users.map((u) => u.id));
    expect(seed.usuarios.every((u) => authIds.has(u.id))).toBe(true);
    const roles = new Set(seed.usuarios.map((u) => u.rol_id));
    expect(roles.size).toBe(seed.roles.length);
  });

  it("keeps installment totals consistent with the policy premium", () => {
    for (const p of seed.polizas.slice(0, 10)) {
      const cobertura = seed.coberturas.find((c) => c.id === p.cobertura_id);
      const total = seed.pagos.filter((pg) => pg.poliza_id === p.id).reduce((s, pg) => s + pg.monto, 0);
      expect(Math.abs(total - cobertura.prima_total)).toBeLessThan(1);
    }
  });
});

describe("demo database functions", () => {
  it("serves the cascading vehicle catalog", async () => {
    const client = db();
    const { data: marcas } = await client.rpc("get_todas_marcas");
    expect(marcas.length).toBeGreaterThan(5);
    const { data: tipos } = await client.rpc("get_tipos_por_marca", { p_marca: marcas[0].marca });
    expect(tipos.length).toBeGreaterThan(0);
    const { data: versiones } = await client.rpc("get_versiones_por_marca_tipo", { p_marca: marcas[0].marca, p_tipo: tipos[0].tipo });
    expect(versiones[0]).toHaveProperty("dc");
  });

  it("finds previous debts for the same vehicle", async () => {
    const client = db();
    const debt = seed.pagos.find((p) => p.estatus === "ADEUDO");
    const poliza = seed.polizas.find((p) => p.id === debt.poliza_id);
    const { data } = await client.rpc("adeudos_previos", { p_num_serie: poliza.num_serie });
    expect(data.some((d) => d.poliza_id === poliza.id)).toBe(true);
  });

  it("lets anyone verify a policy by its certificate number", async () => {
    const client = db();
    const { data } = await client.rpc("verificar_poliza_publica", { p_constancia: seed.polizas[0].constancia });
    expect(data.numero_poliza).toBe(seed.polizas[0].numero_poliza);
  });

  it("issues sequential pass numbers", async () => {
    const client = db();
    const a = (await client.rpc("siguiente_folio", { p_tipo: "taller" })).data;
    const b = (await client.rpc("siguiente_folio", { p_tipo: "taller" })).data;
    expect(a).not.toBe(b);
  });
});
