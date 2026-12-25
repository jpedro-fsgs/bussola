import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AssetPage from "@/components/asset/AssetPage";
import { getAssetData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ ticker: string }> }): Promise<Metadata> {
  const { ticker } = await params;
  const symbol = decodeURIComponent(ticker).toUpperCase();
  return { title: `${symbol} — ficha completa`, description: `Fundamentos, valuation em faixa, análise técnica e fluxo de ${symbol} com dados públicos oficiais.` };
}

export default async function AtivoPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const symbol = decodeURIComponent(ticker).trim().toUpperCase();
  const data = await getAssetData(symbol);
  if (!data) notFound();
  return <AssetPage data={data} />;
}
