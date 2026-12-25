import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { normalizeTicker, toNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const USER = "local";
const KINDS = ["preco_acima", "preco_abaixo", "preco_teto", "dy_acima", "provento_anunciado"] as const;

export async function GET() {
  try {
    const rows = await q("SELECT id, symbol, kind, params, active, triggered, last_value, last_message, created_at, last_triggered_at FROM alerts WHERE user_id=$1 ORDER BY id DESC", [USER]);
    return NextResponse.json({ alerts: rows });
  } catch {
    return NextResponse.json({ error: "não foi possível carregar os alertas" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const symbol = normalizeTicker(String(body?.symbol ?? ""));
    const kind = String(body?.kind ?? "");
    if (!/^[A-Z0-9]{4,12}$/.test(symbol)) return NextResponse.json({ error: "ticker inválido" }, { status: 400 });
    if (!KINDS.includes(kind as (typeof KINDS)[number])) return NextResponse.json({ error: "tipo de alerta inválido" }, { status: 400 });
    const exists = await q("SELECT 1 FROM tickers WHERE symbol=$1", [symbol]);
    if (!exists.length) return NextResponse.json({ error: `ticker ${symbol} não existe no catálogo` }, { status: 404 });

    const raw = body?.params && typeof body.params === "object" ? body.params : {};
    let params: Record<string, number> = {};
    if (kind === "preco_acima" || kind === "preco_abaixo") {
      const limite = toNumber(raw.limite);
      if (limite === null || limite <= 0) return NextResponse.json({ error: "informe um limite de preço positivo" }, { status: 400 });
      params = { limite };
    } else if (kind === "dy_acima") {
      const valor = toNumber(raw.valor);
      if (valor === null || valor <= 0 || valor > 100) return NextResponse.json({ error: "informe o DY alvo em % (0–100)" }, { status: 400 });
      params = { valor };
    } else if (kind === "preco_teto") {
      if (raw.teto !== undefined && raw.teto !== null && raw.teto !== "") {
        const teto = toNumber(raw.teto);
        if (teto === null || teto <= 0) return NextResponse.json({ error: "preço-teto inválido" }, { status: 400 });
        params = { teto };
      }
    } else if (kind === "provento_anunciado") {
      const dias = raw.dias === undefined || raw.dias === "" ? 7 : toNumber(raw.dias);
      if (dias === null || dias < 1 || dias > 60) return NextResponse.json({ error: "dias deve estar entre 1 e 60" }, { status: 400 });
      params = { dias };
    }
    const rows = await q(
      "INSERT INTO alerts (user_id, symbol, kind, params) VALUES ($1,$2,$3,$4::jsonb) RETURNING id, symbol, kind, params, active, triggered, created_at",
      [USER, symbol, kind, JSON.stringify(params)],
    );
    return NextResponse.json({ ok: true, alert: rows[0] }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "não foi possível criar o alerta" }, { status: 500 });
  }
}
