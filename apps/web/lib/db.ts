import { Pool, types } from "pg";

// DATE (OID 1082) como string YYYY-MM-DD para evitar deslocamento de fuso
types.setTypeParser(1082, (v: string) => v);

const globalForPg = globalThis as unknown as { bussolaPool?: Pool };

export const pool =
  globalForPg.bussolaPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL || "postgresql://bussola@127.0.0.1:5433/bussola",
    max: 8,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "bussola-web",
  });

if (process.env.NODE_ENV !== "production") globalForPg.bussolaPool = pool;

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool.query(text, params as any[]);
  return res.rows as T[];
}

export async function one<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}
