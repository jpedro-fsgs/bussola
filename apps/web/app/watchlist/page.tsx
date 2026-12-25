import type { Metadata } from "next";
import WatchlistClient from "@/components/WatchlistClient";
import { getWatchlistData } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Watchlist e alertas" };

export default async function WatchlistPage({ searchParams }: { searchParams: Promise<{ ticker?: string; novo?: string }> }) {
  const sp = await searchParams;
  const { items, alerts } = await getWatchlistData();
  const initialTicker = sp.ticker ? String(sp.ticker).toUpperCase().replace(/[^A-Z0-9]/g, "") : null;
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Watchlist</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)" }}>Acompanhe o que importa — e seja avisado quando o critério mudar</h1>
          <p>Lista local (single-user), KPIs fundamentalistas das empresas, preço e alertas de preço, preço-teto de Bazin, DY e proventos. Tudo armazenado no Postgres do projeto, sem cadastro e sem envio de e-mail.</p>
        </div>
      </div>
      <WatchlistClient items={items} alerts={alerts} initialTicker={initialTicker} openNew={sp.novo === "1"} />
    </div>
  );
}
