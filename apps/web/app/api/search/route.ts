import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const term = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (term.length < 1) return NextResponse.json({ results: [] });
  if (term.length > 40) return NextResponse.json({ error: "termo muito longo" }, { status: 400 });
  const like = `%${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const prefix = `${term.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await q(
    `SELECT t.symbol, COALESCE(c.name, t.name) AS name, t.tipo,
            COALESCE(sm.sector, 'Não classificado') AS setor,
            (t.symbol ILIKE $2) AS is_prefix
     FROM tickers t
     LEFT JOIN companies c ON c.cnpj = t.company_cnpj
     LEFT JOIN LATERAL (
       SELECT sector FROM sector_members s WHERE s.symbol = t.symbol
       ORDER BY (s.sector IN ('FIIs','ETFs')) ASC, s.sector LIMIT 1
     ) sm ON true
     WHERE t.ativo AND (t.symbol ILIKE $1 ESCAPE '\\' OR c.name ILIKE $1 ESCAPE '\\' OR t.name ILIKE $1 ESCAPE '\\')
     ORDER BY is_prefix DESC, (t.company_cnpj IS NULL), length(t.symbol), t.symbol
     LIMIT 12`,
    [like, prefix],
  );
  return NextResponse.json({ results: rows });
}
