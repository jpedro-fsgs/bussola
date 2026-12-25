import type { Metadata } from "next";
import CompareClient from "@/components/CompareClient";
import { getScreenerRows } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Comparar ativos" };

export default async function CompararPage({ searchParams }: { searchParams: Promise<{ t?: string | string[] }> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.t) ? sp.t.join(",") : (sp.t ?? "");
  const initial = raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 5);
  const rows = await getScreenerRows();
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Comparador</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)" }}>Até 5 ativos, métrica a métrica</h1>
          <p>Selecione de 2 a 5 tickers. As linhas são métricas fundamentalistas e de valuation; o melhor e o pior valor de cada linha com direção definida aparecem discretamente destacados e rotulados — nunca só pela cor.</p>
        </div>
      </div>
      <CompareClient rows={rows} initial={initial} />
    </div>
  );
}
