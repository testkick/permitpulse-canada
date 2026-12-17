import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __ppPool: Pool | undefined;
}

function makePool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const isLocal = /localhost|127\.0\.0\.1|\.railway\.internal/.test(url);
  return new Pool({
    connectionString: url,
    max: Number(process.env.PG_POOL_MAX ?? 5),
    ssl: isLocal || process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false },
  });
}

export const pool: Pool = global.__ppPool ?? (global.__ppPool = makePool());

export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool.query(text, params);
  return res.rows as T[];
}
