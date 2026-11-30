// TEST HELPER: a tiny stand-in for the Supabase client on top of PGlite, so the real repo.ts
// functions (and the SQL functions they call) can be tested end to end without a network.
// Supports only what repo.ts uses: from().select().eq().gte().lte().order().maybeSingle()/single(),
// count with head, and rpc().
import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";

type Filter = { col: string; op: "=" | ">=" | "<="; value: unknown };

type Result = { data: unknown; error: { message: string } | null; count?: number };

class Query implements PromiseLike<Result> {
  private filters: Filter[] = [];
  private mode: "many" | "one" | "maybe" = "many";
  private countOnly = false;
  constructor(
    private db: PGlite,
    private table: string,
    private cols: string,
  ) {}
  select(cols = "*", opts?: { count?: string; head?: boolean }) {
    this.cols = cols;
    this.countOnly = Boolean(opts?.head);
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push({ col, op: "=", value });
    return this;
  }
  gte(col: string, value: unknown) {
    this.filters.push({ col, op: ">=", value });
    return this;
  }
  lte(col: string, value: unknown) {
    this.filters.push({ col, op: "<=", value });
    return this;
  }
  order() {
    return this;
  }
  single() {
    this.mode = "one";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  private async run(): Promise<Result> {
    const where = this.filters.map((f, i) => `${f.col} ${f.op} $${i + 1}`).join(" and ");
    const sql = `select ${this.countOnly ? "count(*)::int as n" : this.cols} from ${this.table}${where ? ` where ${where}` : ""}`;
    try {
      const res = await this.db.query<Record<string, unknown>>(sql, this.filters.map((f) => f.value));
      // Postgres date/time come back as Date/strings; normalise dates to YYYY-MM-DD like PostgREST
      const rows = res.rows.map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? (k.endsWith("_at") ? v.toISOString() : v.toISOString().slice(0, 10)) : v])),
      );
      if (this.countOnly) return { data: null, error: null, count: rows[0].n as number };
      if (this.mode === "many") return { data: rows, error: null };
      if (this.mode === "one" && rows.length !== 1) return { data: null, error: { message: "not exactly one row" } };
      return { data: rows[0] ?? null, error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  }
  then<T1 = Result, T2 = never>(
    ok?: ((v: Result) => T1 | PromiseLike<T1>) | null,
    fail?: ((e: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return this.run().then(ok, fail);
  }
}

export function pgliteClient(db: PGlite): SupabaseClient {
  const client = {
    from: (table: string) => new Query(db, table, "*"),
    rpc: async (name: string, args: Record<string, unknown>) => {
      const keys = Object.keys(args);
      const sql = `select ${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as result`;
      try {
        const res = await db.query<{ result: unknown }>(sql, keys.map((k) => args[k]));
        return { data: res.rows[0]?.result ?? null, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },
  };
  return client as unknown as SupabaseClient;
}
