import type { Metadata } from "next";
import PortfolioClient from "@/components/PortfolioClient";
import { getPortfolioData } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Carteira" };

export default async function CarteiraPage() {
  const data = await getPortfolioData();
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Carteira</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)" }}>Suas posições, marcadas a mercado com dados públicos</h1>
          <p>Posições manuais, importação de CSV de negócios e acompanhamento de rentabilidade contra CDI e IBOV (via BOVA11). Nada é conectado à sua corretora e nenhuma ordem é executada.</p>
        </div>
      </div>
      <PortfolioClient data={data} />
    </div>
  );
}
