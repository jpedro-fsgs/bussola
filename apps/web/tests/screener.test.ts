import { describe, expect, it } from "vitest";
import { applyScreener, csvScreener, EMPTY_FILTERS, activeFilterCount } from "@/lib/screener";

const rows: any[] = [
  { symbol: "AAA3", name: "Alfa", setor: "Energia", tipo: "ON", preco: 10, data_preco: "2026-12-23", pl: 8, pvp: 1.1, dy: 0.08, payout: 0.6, roe: 0.2, roic: 0.15, ev_ebitda: 4, div_liquida_ebitda: 1.0, margem_liquida: 0.12, f_score: 8, m_score: -2.5, market_cap: 5e9, graham_number: 15, graham_revisado: 18, bazin_teto: 12, rim_valor: 11, dcf_base: 14, defensivos_aprovados: 6, modelo_primario: "DCF FCFF", dy_aproximado: true },
  { symbol: "BBB3", name: "Beta", setor: "Varejo", tipo: "ON", preco: 20, data_preco: "2026-12-23", pl: 25, pvp: 3.5, dy: 0.01, payout: 0.25, roe: 0.10, roic: 0.06, ev_ebitda: 12, div_liquida_ebitda: 3.5, margem_liquida: 0.03, f_score: 4, m_score: -1.2, market_cap: 2e9, graham_number: null, graham_revisado: null, bazin_teto: 2, rim_valor: null, dcf_base: null, defensivos_aprovados: 2, modelo_primario: "DCF FCFF", dy_aproximado: true },
  { symbol: "CCC3", name: "Gama", setor: "Energia", tipo: "PN", preco: 5, data_preco: "2026-12-23", pl: null, pvp: 0.8, dy: null, payout: null, roe: -0.05, roic: null, ev_ebitda: null, div_liquida_ebitda: null, margem_liquida: null, f_score: null, m_score: null, market_cap: 1e9, graham_number: null, graham_revisado: null, bazin_teto: null, rim_valor: null, dcf_base: null, defensivos_aprovados: null, modelo_primario: "DCF FCFF", dy_aproximado: false },
];

describe("screener", () => {
  it("sem filtros retorna tudo", () => {
    expect(applyScreener(rows, EMPTY_FILTERS)).toHaveLength(3);
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  });

  it("filtros combinados e N/A exclusions", () => {
    const f = { ...EMPTY_FILTERS, plMax: "10", pvpMax: "1.5", dyMin: "6", payoutMax: "100" };
    expect(activeFilterCount(f)).toBe(4);
    const out = applyScreener(rows, f);
    expect(out.map((r) => r.symbol)).toEqual(["AAA3"]);
    expect(applyScreener(rows, { ...f, dyMin: "5", roeMin: "15", fScoreMin: "7" }).map((r) => r.symbol)).toEqual(["AAA3"]);
    // CCC3 não tem P/L; qualquer filtro de P/L o exclui
    expect(applyScreener(rows, { ...EMPTY_FILTERS, plMin: "0" }).map((r) => r.symbol)).toEqual(["AAA3", "BBB3"]);
  });

  it("preset baixa dívida e setor", () => {
    const out = applyScreener(rows, { ...EMPTY_FILTERS, dlEbitdaMax: "1.5", liquidezMin: "", setor: "Energia" });
    expect(out.map((r) => r.symbol)).toEqual(["AAA3"]);
    expect(applyScreener(rows, { ...EMPTY_FILTERS, dlEbitdaMax: "1.5" }).map((r) => r.symbol)).toEqual(["AAA3"]);
    expect(applyScreener(rows, { ...EMPTY_FILTERS, grahamMin: "5" }).map((r) => r.symbol)).toEqual(["AAA3"]);
  });

  it("CSV com BOM, cabeçalho e N/A vazio", () => {
    const csv = csvScreener([rows[0], rows[2]]);
    expect(csv.startsWith("\ufeff")).toBe(true);
    const lines = csv.replace("\ufeff", "").trim().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("ticker;nome;setor");
    expect(lines[1]).toContain("AAA3;Alfa;Energia;ON;10,00;2026-12-23;8,00;1,10;8,00;sim;60,00");
    expect(lines[2]).toContain("CCC3;Gama;Energia;PN;5,00;2026-12-23;;0,80;;nao;;-5,00;");
  });
});
