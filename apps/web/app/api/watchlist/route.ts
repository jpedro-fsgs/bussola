import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { normalizeTicker } from "@/lib/format";

export const dynamic = "force-dynamic";

const USER = "local";

async function tickerExists(symbol: string): Promise<boolean> {
  const rows = await q<{ ok: boolean }>("SELECT true AS ok FROM tickers WHERE symbol=$1", [symbol]);
  return rows.length > 0;
}

export async function GET() {
  try {
    const rows = await q("SELECT symbol, added_at FROM watchlist WHERE user_id=$1 ORDER BY added_at DESC", [USER]);
    return NextResponse.json({ items: rows });
  } catch {
    return NextResponse.json({ error: "não foi possível carregar a watchlist" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const symbol = normalizeTicker(String(body?.symbol ?? ""));
    if (!/^[A-Z0-9]{4,12}$/.test(symbol)) return NextResponse.json({ error: "ticker inválido" }, { status: 400 });
    if (!(await tickerExists(symbol))) return NextResponse.json({ error: `ticker ${symbol} não existe no catálogo` }, { status: 404 });
    await q("INSERT INTO watchlist (user_id, symbol) VALUES ($1,$2) ON CONFLICT (user_id, symbol) DO NOTHING", [USER, symbol]);
    return NextResponse.json({ ok: true, symbol, watchlisted: true }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "não foi possível adicionar à watchlist" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const symbol = normalizeTicker(req.nextUrl.searchParams.get("symbol") ?? "");
    if (!symbol) return NextResponse.json({ error: "symbol obrigatório" }, { status: 400 });
    await q("DELETE FROM watchlist WHERE user_id=$1 AND symbol=$2", [USER, symbol]);
    return NextResponse.json({ ok: true, symbol, watchlisted: false });
  } catch {
    return NextResponse.json({ error: "não foi possível remover da watchlist" }, { status: 500 });
  }
}
