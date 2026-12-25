/** Regras de alerta e resumos derivados de snapshots já calculados pelo ETL. */
export type RedFlag = { code: string; label: string; active: boolean; detail: string; avaliado: boolean };

type MinimalData = { history: Record<string, any>[]; ind: Record<string, any> | null; val: Record<string, any> | null };

function n(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? x : null;
}

export function buildRedFlags(data: MinimalData): RedFlag[] {
  const { history, ind, val } = data;
  const rows = history ?? [];
  const last = rows.length ? rows[rows.length - 1] : null;
  const prev = rows.length > 1 ? rows[rows.length - 2] : null;
  const prev2 = rows.length > 2 ? rows[rows.length - 3] : null;
  const fin = ind?.tipo_plano === "financeira";
  const out: RedFlag[] = [];

  const lucro = n(last?.lucro_liquido);
  out.push({
    code: "lucro_negativo", label: "Lucro negativo no último exercício", avaliado: lucro !== null,
    active: lucro !== null && lucro <= 0,
    detail: lucro === null ? "sem lucro líquido consolidado" : lucro <= 0 ? "lucro líquido consolidado ≤ 0" : "lucro líquido consolidado positivo",
  });

  const payout = n(ind?.payout);
  const payoutStatus = ind?.payout_status;
  out.push({
    code: "payout_prejuizo", label: "Payout não calculado por prejuízo", avaliado: Boolean(ind),
    active: payoutStatus === "prejuizo",
    detail: payoutStatus === "prejuizo" ? "lucro ≤ 0: payout fica N/A" : "não se aplica",
  });
  out.push({
    code: "payout_gt_100", label: "Payout acima de 100%", avaliado: payout !== null,
    active: payout !== null && payout > 1,
    detail: payout === null ? "payout indisponível" : `payout de ${(payout * 100).toFixed(1)}%`,
  });

  const dlEbitda = n(ind?.div_liquida_ebitda);
  out.push({
    code: "divida_ebitda", label: "Dívida líquida > 3× EBITDA", avaliado: !fin && dlEbitda !== null,
    active: !fin && dlEbitda !== null && dlEbitda > 3,
    detail: fin ? "não se aplica a financeiras" : dlEbitda === null ? "EBITDA indisponível ou ≤ 0" : `dívida líquida/EBITDA de ${dlEbitda.toFixed(2)}×`,
  });

  const fclLast = n(last?.fcl), fclPrev = n(prev?.fcl);
  const fclAvaliado = fclLast !== null && fclPrev !== null;
  out.push({
    code: "fcl_negativo_recorrente", label: "FCL negativo recorrente (2 anos)", avaliado: fclAvaliado,
    active: fclAvaliado && fclLast < 0 && fclPrev < 0,
    detail: fclAvaliado ? `FCL de ${last?.dt_refer?.slice(0, 4)} e ${prev?.dt_refer?.slice(0, 4)} ${fclLast < 0 && fclPrev < 0 ? "ambos negativos" : "não ambos negativos"}` : "sem FCL em dois exercícios",
  });

  const r0 = n(last?.receita), r1 = n(prev?.receita), r2 = n(prev2?.receita);
  const recAvaliado = r0 !== null && r1 !== null && r2 !== null;
  out.push({
    code: "receita_caindo", label: "Receita caindo por 2 anos", avaliado: recAvaliado,
    active: recAvaliado && r0 < r1 && r1 < r2,
    detail: recAvaliado ? "queda consecutiva em dois exercícios comparados" : "sem receita em três exercícios",
  });

  const f = n(ind?.f_score);
  out.push({
    code: "f_score_baixo", label: "F-Score ≤ 3", avaliado: !fin && f !== null,
    active: !fin && f !== null && f <= 3,
    detail: fin ? "não se aplica a financeiras" : f === null ? "F-Score indisponível" : `F-Score ${f}/9`,
  });

  const m = n(ind?.m_score);
  out.push({
    code: "m_score_suspeito", label: "M-Score > −1,78", avaliado: !fin && m !== null,
    active: !fin && m !== null && m > -1.78,
    detail: fin ? "não se aplica a financeiras" : m === null ? "M-Score indisponível" : `M-Score ${m.toFixed(2)} — ${m > -1.78 ? "acima do corte de suspeita" : "abaixo do corte de suspeita"}`,
  });

  const acc = n(ind?.accruals);
  out.push({
    code: "accruals_altos", label: "Accruals > 10% do ativo", avaliado: !fin && acc !== null,
    active: !fin && acc !== null && acc > 0.1,
    detail: fin ? "não se aplica a financeiras" : acc === null ? "accruals indisponíveis" : `accruals de ${(acc * 100).toFixed(1)}% do ativo médio`,
  });

  return out;
}

/** Diferença percentual do preço em relação a um valor de modelo: (preço ÷ valor − 1). Negativo = preço abaixo. */
export function priceVsModel(price: number | null | undefined, value: number | null | undefined): number | null {
  const p = n(price), v = n(value);
  if (p === null || v === null || v <= 0) return null;
  return (p / v - 1) * 100;
}

export function modelDiscountLabel(price: number | null | undefined, value: number | null | undefined): string {
  const d = priceVsModel(price, value);
  if (d === null) return "N/A";
  if (Math.abs(d) < 0.5) return "preço em linha com o modelo";
  return d < 0 ? `preço ${Math.abs(d).toFixed(1)}% abaixo do modelo` : `preço ${d.toFixed(1)}% acima do modelo`;
}

export type RangeItem = { label: string; value: number; group: "modelo" | "preco" };

export function buildRangeItems(val: Record<string, any> | null, price: number | null): RangeItem[] {
  if (!val) return [];
  const items: RangeItem[] = [];
  const push = (label: string, v: unknown) => {
    const x = n(v);
    if (x !== null && x > 0) items.push({ label, value: x, group: "modelo" });
  };
  push("Graham Number", val.graham_number);
  push("Graham revisado", val.graham_revisado);
  push("Bazin 6%", val.bazin_teto);
  push("RIM", val.rim_valor);
  push("DCF conservador", val.dcf_bear);
  push("DCF base", val.dcf_base);
  push("DCF otimista", val.dcf_bull);
  if (price !== null && price > 0) items.push({ label: "Preço atual", value: price, group: "preco" });
  return items;
}

/** Série de proventos anuais (DPA) a partir do histórico canônico. */
export function annualDpa(history: Record<string, any>[]): { year: number; dpa: number | null; payout: number | null; total: number | null }[] {
  return history.map((h) => {
    const div = n(h.dividendos_jcp_pago);
    const acoes = n(h.acoes_total);
    const lucro = n(h.lucro_liquido);
    return {
      year: Number(String(h.dt_refer).slice(0, 4)),
      dpa: div !== null && acoes && acoes > 0 ? div / acoes : null,
      payout: div !== null && lucro && lucro > 0 ? div / lucro : null,
      total: div,
    };
  });
}
