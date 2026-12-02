import { describe, it, expect, vi, afterEach } from "vitest";
import { calcularEstatus, numeroALetras } from "../services/polizas";
import { nCuotasDeFormaPago, isoAMX, isoAMXCorto } from "../utils/recibo";
import { hoyISO } from "../utils/fecha";
import { polizaCancelada, etiquetaCancelada } from "../features/pagos/cuotasAmparo";

afterEach(() => vi.useRealTimers());

describe("calcularEstatus", () => {
  it("never overrides final statuses stored in the database", () => {
    expect(calcularEstatus("CANCELADA", "2099-01-01")).toBe("CANCELADA");
    expect(calcularEstatus("ELIMINADA", "2099-01-01")).toBe("ELIMINADA");
  });

  it("derives the live status from the end date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T15:00:00"));
    expect(calcularEstatus("VIGENTE", "2026-06-09")).toBe("VENCIDA");
    expect(calcularEstatus("VIGENTE", "2026-07-05")).toBe("POR VENCER");
    expect(calcularEstatus("VIGENTE", "2026-12-31")).toBe("VIGENTE");
  });
});

describe("numeroALetras", () => {
  it("writes amounts the way they appear on receipts", () => {
    expect(numeroALetras(0)).toBe("CERO PESOS 00/100 M.N.");
    expect(numeroALetras(1000)).toBe("MIL PESOS 00/100 M.N.");
    expect(numeroALetras(2500.5)).toMatch(/^DOS MIL QUINIENTOS PESOS 50\/100 M\.N\.$/);
  });
});

describe("recibos", () => {
  it("knows how many installments each payment plan has", () => {
    expect(nCuotasDeFormaPago("CONTADO")).toBe(1);
    expect(nCuotasDeFormaPago("4 PARCIALES")).toBe(4);
    expect(nCuotasDeFormaPago("PARCIALES")).toBe(4); // legacy value
    expect(nCuotasDeFormaPago(undefined)).toBe(1);
  });

  it("formats ISO dates as Mexican dates", () => {
    expect(isoAMX("2026-03-07")).toBe("07/03/2026");
    expect(isoAMXCorto("2026-03-07")).toBe("07/03/26");
    expect(isoAMX(null)).toBe("");
  });

  it("uses the local calendar day for 'today' (not UTC)", () => {
    expect(hoyISO(new Date(2026, 0, 31, 23, 30))).toBe("2026-01-31");
  });
});

describe("pólizas de otras aseguradoras", () => {
  it("treats a policy as cancelled if it or its own-insurer copy was cancelled", () => {
    expect(polizaCancelada({ cancelada: true })).toBe(true);
    expect(polizaCancelada({ poliza_aura_estatus: "ANULADA" })).toBe(true);
    expect(polizaCancelada({ poliza_aura_estatus: "VENCIDA" })).toBe(false);
    expect(etiquetaCancelada({ cancelada: true })).toBe("CANCELADA");
  });
});
