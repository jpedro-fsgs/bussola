import { describe, expect, it } from "vitest";
import { annualDpa, buildRangeItems, buildRedFlags, modelDiscountLabel, priceVsModel } from "@/lib/analysis";

const baseHistory = [
  { dt_refer: "2023-12-31", receita: 120, fcl: -1, lucro_liquido: 10, dividendos_jcp_pago: 5, acoes_total: 100 },
  { dt_refer: "2024-12-31", receita: 110, fcl: -2, lucro_liquido: 12, dividendos_jcp_pago: 6, acoes_total: 100 },
  { dt_refer: "2025-12-31", receita: 100, fcl: -3, lucro_liquido: 20, dividendos_jcp_pago: 25, acoes_total: 100 },
];

describe("red flags", () => {
  it("dispara regras quando os limiares são cruzados", () => {
    const flags = buildRedFlags({
      history: baseHistory,
      ind: { tipo_plano: "geral", payout: 1.25, payout_status: "ok", div_liquida_ebitda: 3.5, f_score: 3, m_score: -1.5, accruals: 0.12 },
      val: null,
    });
    const active = Object.fromEntries(flags.map((f) => [f.code, f.active]));
    expect(active.lucro_negativo).toBe(false);
    expect(active.payout_gt_100).toBe(true);
    expect(active.divida_ebitda).toBe(true);
    expect(active.fcl_negativo_recorrente).toBe(true);
    expect(active.receita_caindo).toBe(true);
    expect(active.f_score_baixo).toBe(true);
    expect(active.m_score_suspeito).toBe(true);
    expect(active.accruals_altos).toBe(true);
  });

  it("silencia quando não há cruzamento e trata financeiras como N/A", () => {
    const flags = buildRedFlags({
      history: baseHistory.slice(0, 2),
      ind: { tipo_plano: "financeira", payout: 0.4, payout_status: "ok", div_liquida_ebitda: null, f_score: null, m_score: null, accruals: null },
      val: null,
    });
    const by = Object.fromEntries(flags.map((f) => [f.code, f]));
    expect(by.payout_gt_100.active).toBe(false);
    expect(by.divida_ebitda.avaliado).toBe(false);
    expect(by.f_score_baixo.avaliado).toBe(false);
    expect(by.m_score_suspeito.avaliado).toBe(false);
    expect(by.accruals_altos.avaliado).toBe(false);
    expect(by.receita_caindo.avaliado).toBe(false);
  });

  it("payout por prejuízo", () => {
    const flags = buildRedFlags({ history: baseHistory, ind: { tipo_plano: "geral", payout_status: "prejuizo" }, val: null });
    expect(flags.find((f) => f.code === "payout_prejuizo")?.active).toBe(true);
  });
});

describe("modelos e faixa", () => {
  it("desconto/ágio em relação ao modelo", () => {
    expect(priceVsModel(41.04, 78.75)).toBeCloseTo(-47.89, 1);
    expect(modelDiscountLabel(41.04, 78.75)).toContain("abaixo");
    expect(modelDiscountLabel(100, 80)).toContain("acima");
    expect(priceVsModel(10, null)).toBeNull();
    expect(modelDiscountLabel(10, 0)).toBe("N/A");
  });

  it("faixa ignora valores ausentes/não positivos e inclui o preço", () => {
    const items = buildRangeItems({ graham_number: 78.75, bazin_teto: 131.4, dcf_base: null, dcf_bull: -3 }, 41.04);
    expect(items.map((i) => i.label)).toEqual(["Graham Number", "Bazin 6%", "Preço atual"]);
  });

  it("DPA anual", () => {
    const dpa = annualDpa(baseHistory);
    expect(dpa[2].dpa).toBeCloseTo(0.25);
    expect(dpa[2].payout).toBeCloseTo(1.25);
    expect(dpa[2].total).toBe(25);
  });
});
