import type { Metadata } from "next";
import ScreenerClient from "@/components/ScreenerClient";
import { getScreenerRows } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Screener fundamentalista" };

export default async function ScreenerPage() {
  const rows = await getScreenerRows();
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Screener</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)" }}>Filtre a bolsa por fundamentos, não por palpites</h1>
          <p>Filtros combináveis sobre P/L, P/VP, DY, payout, ROE, ROIC, dívida, EV/EBITDA, margem, F-Score, porte, liquidez, setor e critérios defensivos de Graham. Ordenação visível, contagem de elegíveis e exportação CSV.</p>
        </div>
      </div>
      <ScreenerClient rows={rows} />
    </div>
  );
}
