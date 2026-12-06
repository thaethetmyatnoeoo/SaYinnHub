import pg from "pg";
import { positiveInteger } from "./runtime.js";

// One bounded pool per database URL, shared by root and every shop adapter.
const pools = new Map();
export function acquirePostgres(url) {
  let entry = pools.get(url);
  if (!entry) {
    const pool = new pg.Pool({
      connectionString: url,
      max: positiveInteger(process.env.PG_POOL_MAX, 10, "PG_POOL_MAX", 100),
      connectionTimeoutMillis: positiveInteger(
        process.env.PG_CONNECT_TIMEOUT_MS,
        5000,
        "PG_CONNECT_TIMEOUT_MS",
      ),
      idleTimeoutMillis: positiveInteger(
        process.env.PG_IDLE_TIMEOUT_MS,
        30000,
        "PG_IDLE_TIMEOUT_MS",
      ),
      statement_timeout: positiveInteger(
        process.env.PG_STATEMENT_TIMEOUT_MS,
        15000,
        "PG_STATEMENT_TIMEOUT_MS",
      ),
      idle_in_transaction_session_timeout: 30000,
    });
    // pg removes failed idle clients; avoid an unhandled error killing the process.
    pool.on("error", () =>
      console.error(
        "PostgreSQL idle connection failed; the pool will reconnect.",
      ),
    );
    entry = { pool, references: 0 };
    pools.set(url, entry);
  }
  entry.references++;
  let closed = false;
  return {
    pool: entry.pool,
    async close() {
      if (closed) return;
      closed = true;
      if (--entry.references === 0) {
        pools.delete(url);
        await entry.pool.end();
      }
    },
  };
}

export function validateSchema(schema) {
  if (schema !== undefined && !/^sayinn_[a-f0-9]{32}$/.test(schema))
    throw new Error("Invalid shop schema");
  return schema || "public";
}

export async function inSchema(pool, schema, callback) {
  const selected = validateSchema(schema);
  const client = await pool.connect();
  let discard;
  try {
    await client.query("BEGIN");
    // LOCAL expires at commit/rollback. No fallback to public for shop data.
    await client.query("SELECT set_config('search_path', $1, true)", [
      selected,
    ]);
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      discard = rollbackError;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
