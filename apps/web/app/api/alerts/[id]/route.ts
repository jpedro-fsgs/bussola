import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: idRaw } = await ctx.params;
    const id = Number(idRaw);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "id inválido" }, { status: 400 });
    const body = await req.json().catch(() => null);
    if (typeof body?.active !== "boolean") return NextResponse.json({ error: "active booleano obrigatório" }, { status: 400 });
    const rows = await q(
      "UPDATE alerts SET active=$1, triggered = CASE WHEN $1 THEN triggered ELSE false END WHERE id=$2 AND user_id='local' RETURNING id, active, triggered",
      [body.active, id],
    );
    if (!rows.length) return NextResponse.json({ error: "alerta não encontrado" }, { status: 404 });
    return NextResponse.json({ ok: true, alert: rows[0] });
  } catch {
    return NextResponse.json({ error: "não foi possível atualizar o alerta" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id: idRaw } = await ctx.params;
    const id = Number(idRaw);
    if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "id inválido" }, { status: 400 });
    const rows = await q("DELETE FROM alerts WHERE id=$1 AND user_id='local' RETURNING id", [id]);
    if (!rows.length) return NextResponse.json({ error: "alerta não encontrado" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "não foi possível remover o alerta" }, { status: 500 });
  }
}
