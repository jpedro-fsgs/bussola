import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { normalizeTicker, toNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const USER = "local";

function splitLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === delim && !inQ) {
      out.push(cur.trim()); cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function parseNumPt(raw: string): number | null {
  let s = raw.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  // se houver mais de um ponto sem vírgula, trata como separador de milhar
  else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  return toNumber(s);
}

function parseDateFlex(raw: string): string | null | "invalid" {
  const s = raw.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) { const d = new Date(`${s}T00:00:00Z`); return Number.isNaN(d.getTime()) ? "invalid" : s; }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? "invalid" : iso;
  }
  return "invalid";
}

export async function POST(req: NextRequest) {
  const client = await pool.connect();
  try {
    const body = await req.json().catch(() => null);
    const csv = String(body?.csv ?? "").replace(/^\uFEFF/, "").trim();
    if (!csv) return NextResponse.json({ error: "CSV vazio" }, { status: 400 });
    const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return NextResponse.json({ error: "CSV precisa de cabeçalho e ao menos uma linha de posição" }, { status: 400 });
    const delim = (lines[0].match(/;/g) ?? []).length >= (lines[0].match(/,/g) ?? []).length ? ";" : ",";
    const header = splitLine(lines[0], delim).map((h) => h.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "_"));
    const col = (names: string[]) => header.findIndex((h) => names.includes(h));
    const iTicker = col(["ticker", "symbol", "ativo"]);
    const iQty = col(["quantidade", "quantity", "qtd", "qtde"]);
    const iAvg = col(["preco_medio", "preco_medio_compra", "avg_price", "preco"]);
    const iDate = col(["data_entrada", "data", "opened_at", "data_compra"]);
    const iNotes = col(["notas", "notes", "observacoes"]);
    if (iTicker < 0 || iQty < 0 || iAvg < 0) {
      return NextResponse.json({ error: "cabeçalho obrigatório: ticker;quantidade;preco_medio;data_entrada;notas" }, { status: 400 });
    }
    const errors: string[] = [];
    const parsed: { symbol: string; quantity: number; avg_price: number; opened_at: string | null; notes: string | null; line: number }[] = [];
    for (let i = 1; i < lines.length; i++) {
      const c = splitLine(lines[i], delim);
      const line = i + 1;
      const symbol = normalizeTicker(c[iTicker] ?? "");
      const qty = parseNumPt(c[iQty] ?? "");
      const avg = parseNumPt(c[iAvg] ?? "");
      const dt = parseDateFlex(iDate >= 0 ? (c[iDate] ?? "") : "");
      const notes = iNotes >= 0 && c[iNotes] ? c[iNotes].slice(0, 500) : null;
      if (!/^[A-Z0-9]{4,12}$/.test(symbol)) { errors.push(`linha ${line}: ticker inválido “${c[iTicker] ?? ""}”`); continue; }
      if (qty === null || qty <= 0) { errors.push(`linha ${line}: quantidade inválida “${c[iQty] ?? ""}”`); continue; }
      if (avg === null || avg < 0) { errors.push(`linha ${line}: preço médio inválido “${c[iAvg] ?? ""}”`); continue; }
      if (dt === "invalid") { errors.push(`linha ${line}: data inválida “${c[iDate] ?? ""}” (use AAAA-MM-DD ou DD/MM/AAAA)`); continue; }
      parsed.push({ symbol, quantity: qty, avg_price: avg, opened_at: dt, notes, line });
    }
    // valida tickers no catálogo
    if (errors.length === 0) {
      const symbols = [...new Set(parsed.map((p) => p.symbol))];
      const found = await client.query("SELECT symbol FROM tickers WHERE symbol = ANY($1::text[])", [symbols]);
      const ok = new Set(found.rows.map((r: { symbol: string }) => r.symbol));
      for (const p of parsed) if (!ok.has(p.symbol)) errors.push(`linha ${p.line}: ticker ${p.symbol} não existe no catálogo`);
    }
    if (errors.length) return NextResponse.json({ error: "importação cancelada: corrija as linhas e tente novamente", errors }, { status: 400 });

    await client.query("BEGIN");
    let inserted = 0, updated = 0;
    for (const p of parsed) {
      const existing = await client.query("SELECT id FROM portfolio_positions WHERE user_id=$1 AND symbol=$2 ORDER BY id LIMIT 1", [USER, p.symbol]);
      if (existing.rows.length) {
        await client.query("UPDATE portfolio_positions SET quantity=$1, avg_price=$2, opened_at=$3, notes=$4 WHERE id=$5", [p.quantity, p.avg_price, p.opened_at, p.notes, existing.rows[0].id]);
        updated += 1;
      } else {
        await client.query("INSERT INTO portfolio_positions (user_id, symbol, quantity, avg_price, opened_at, notes) VALUES ($1,$2,$3,$4,$5,$6)", [USER, p.symbol, p.quantity, p.avg_price, p.opened_at, p.notes]);
        inserted += 1;
      }
    }
    await client.query("COMMIT");
    return NextResponse.json({ ok: true, imported: inserted + updated, inserted, updated, duplicates: parsed.length - new Set(parsed.map((p) => p.symbol)).size });
  } catch {
    await client.query("ROLLBACK").catch(() => undefined);
    return NextResponse.json({ error: "não foi possível importar o CSV" }, { status: 500 });
  } finally {
    client.release();
  }
}
