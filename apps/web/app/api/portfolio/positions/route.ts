import { NextRequest, NextResponse } from "next/server";
import { pool, q } from "@/lib/db";
import { normalizeTicker, toNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const USER = "local";

export async function POST(req: NextRequest) {
  const client = await pool.connect();
  try {
    const body = await req.json().catch(() => null);
    const symbol = normalizeTicker(String(body?.symbol ?? ""));
    const quantity = toNumber(body?.quantity);
    const avg = toNumber(body?.avg_price);
    const openedRaw = body?.opened_at ? String(body.opened_at) : null;
    const notes = body?.notes ? String(body.notes).slice(0, 500) : null;
    if (!/^[A-Z0-9]{4,12}$/.test(symbol)) return NextResponse.json({ error: "ticker inválido" }, { status: 400 });
    if (quantity === null || quantity <= 0) return NextResponse.json({ error: "quantidade deve ser maior que zero" }, { status: 400 });
    if (avg === null || avg < 0) return NextResponse.json({ error: "preço médio inválido" }, { status: 400 });
    if (openedRaw && !/^\d{4}-\d{2}-\d{2}$/.test(openedRaw)) return NextResponse.json({ error: "data de entrada inválida (use AAAA-MM-DD)" }, { status: 400 });
    const exists = await client.query("SELECT 1 FROM tickers WHERE symbol=$1", [symbol]);
    if (!exists.rows.length) return NextResponse.json({ error: `ticker ${symbol} não existe no catálogo` }, { status: 404 });
    await client.query("BEGIN");
    const rows = await client.query(
      "INSERT INTO portfolio_positions (user_id, symbol, quantity, avg_price, opened_at, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, symbol, quantity, avg_price, opened_at, notes",
      [USER, symbol, quantity, avg, openedRaw, notes],
    );
    await client.query("COMMIT");
    return NextResponse.json({ ok: true, position: rows.rows[0] }, { status: 201 });
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    return NextResponse.json({ error: "não foi possível adicionar a posição" }, { status: 500 });
  } finally {
    client.release();
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "id inválido" }, { status: 400 });
    const rows = await q("DELETE FROM portfolio_positions WHERE id=$1 AND user_id=$2 RETURNING id", [id, USER]);
    if (!rows.length) return NextResponse.json({ error: "posição não encontrada" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "não foi possível remover a posição" }, { status: 500 });
  }
}
