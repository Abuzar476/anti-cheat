import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

export const hasDatabase = Boolean(databaseUrl);

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  (databaseUrl ? new Pool({ connectionString: databaseUrl }) : null);

if (process.env.NODE_ENV !== "production" && pool) {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

// Fallback proxy to prevent build-time crashes when PostgreSQL is not configured
export const db = pool
  ? drizzle(pool)
  : (new Proxy(
      {},
      {
        get() {
          return () => ({
            from: () => ({
              where: () => ({ limit: () => Promise.resolve([]) }),
              orderBy: () => Promise.resolve([]),
              limit: () => Promise.resolve([]),
            }),
            insert: () => ({
              values: () => ({
                returning: () => Promise.resolve([]),
                onConflictDoNothing: () => Promise.resolve(),
                onConflictDoUpdate: () => Promise.resolve(),
              }),
            }),
            update: () => ({
              set: () => ({
                where: () => ({
                  returning: () => Promise.resolve([]),
                }),
              }),
            }),
            delete: () => ({
              where: () => Promise.resolve(),
            }),
            select: () => ({
              from: () => ({
                where: () => ({ limit: () => Promise.resolve([]) }),
                orderBy: () => Promise.resolve([]),
                limit: () => Promise.resolve([]),
              }),
            }),
          });
        },
      },
    ) as unknown as ReturnType<typeof drizzle>);

