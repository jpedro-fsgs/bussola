import { NextResponse } from "next/server";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await pool.query("SELECT 1");
    const runs = await pool.query(
      `SELECT DISTINCT ON (job) job, status, finished_at, rows, error
       FROM etl_runs ORDER BY job, started_at DESC`,
    );
    const lastRuns: Record<string, { status: string; finished_at: string | null; rows: number; error: string | null }> = {};
    for (const r of runs.rows) {
      lastRuns[r.job] = { status: r.status, finished_at: r.finished_at, rows: r.rows, error: r.error };
    }
    return NextResponse.json({ ok: true, db: "up", versao: "1.0.0", app: "bussola", last_runs: lastRuns });
  } catch (err) {
    return NextResponse.json(
      { ok: false, db: "down", app: "bussola", error: err instanceof Error ? err.message : "database unavailable" },
      { status: 503 },
    );
  }
}
