import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { normalizeTicker, toNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const USER = "local";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const symbol = normalizeTicker(String(body?.symbol ?? ""));
    const side = String(body?.side ?? "");
    const date = String(body?.date ?? "");
    const quantity = toNumber(body?.quantity);
    const price = toNumber(body?.price);
    const fees = body?.fees === undefined || body?.fees === "" ? 0 : toNumber(body?.fees);
    if (!/^[A-Z0-9]{4,12}$/.test(symbol)) return NextResponse.json({ error: "ticker inválido" }, { status: 400 });
    if (side !== "compra" && side !== "venda") return NextResponse.json({ error: "lado deve ser compra ou venda" }, { status: 400 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return NextResponse.json({ error: "data inválida (use AAAA-MM-DD)" }, { status: 400 });
    if (quantity === null || quantity <= 0) return NextResponse.json({ error: "quantidade deve ser maior que zero" }, { status: 400 });
    if (price === null || price < 0) return NextResponse.json({ error: "preço inválido" }, { status: 400 });
    if (fees === null || fees < 0) return NextResponse.json({ error: "custos inválidos" }, { status: 400 });
    const exists = await q("SELECT 1 FROM tickers WHERE symbol=$1", [symbol]);
    if (!exists.length) return NextResponse.json({ error: `ticker ${symbol} não existe no catálogo` }, { status: 404 });
    const rows = await q(
      "INSERT INTO portfolio_trades (user_id, symbol, date, side, quantity, price, fees) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, symbol, date, side, quantity, price, fees",
      [USER, symbol, date, side, quantity, price, fees],
    );
    return NextResponse.json({ ok: true, trade: rows[0] }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "não foi possível registrar o negócio" }, { status: 500 });
  }
}
