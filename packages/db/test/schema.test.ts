/** Apply the migration chain and check database guarantees against PostgreSQL. */
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, calls } from "../src/schema";

const client = new PGlite();
const db = drizzle(client);

beforeAll(async () => {
  await client.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon, authenticated;
  `);
  await migrate(db, { migrationsFolder: "./drizzle" });
});

afterAll(() => client.close());

describe("finished call records", () => {
  it("allows Canopy to insert and read calls without allowing updates", async () => {
    const { rows } = await client.query(
      "SELECT has_table_privilege('service_role', 'public.calls', 'SELECT') AS read, has_table_privilege('service_role', 'public.calls', 'INSERT') AS insert, has_table_privilege('service_role', 'public.calls', 'UPDATE') AS update",
    );
    expect(rows).toEqual([{ read: true, insert: true, update: false }]);
  });

  it("keeps a finished call immutable and deduplicates it by Sarvam call ID", async () => {
    const [agent] = await db.insert(agents).values({
      name: "Test agent",
      sarvamAgentId: "sarvam-test-agent",
    }).returning();
    const record = {
      agentId: agent.id,
      sarvamCallId: "sarvam-test-call",
      phoneNumber: "+12025550123",
      finishedAt: new Date("2026-01-01T00:00:00Z"),
      outcome: "completed",
    };
    const [call] = await db.insert(calls).values(record).returning();

    await expect(db.insert(calls).values(record)).rejects.toMatchObject({
      cause: { code: "23505" },
    });
    await expect(db.update(calls).set({ outcome: "changed" }).where(eq(calls.id, call.id)))
      .rejects.toMatchObject({ cause: { code: "55000" } });
    await expect(db.delete(calls).where(eq(calls.id, call.id)))
      .rejects.toMatchObject({ cause: { code: "55000" } });
    await expect(client.exec("TRUNCATE calls, callbacks")).rejects.toMatchObject({ code: "55000" });

    const [stored] = await db.select().from(calls).where(eq(calls.id, call.id));
    expect(stored).toMatchObject(record);
  });

  it("denies direct access to app tables from Supabase client roles", async () => {
    const tables = ["agents", "contacts", "calls", "call_events", "oauth_tokens", "settings", "callbacks"];
    for (const role of ["anon", "authenticated"]) {
      const { rows } = await client.query<{ table_name: string; can_select: boolean }>(
        "SELECT unnest($1::text[]) AS table_name, has_table_privilege($2, unnest($1::text[]), 'SELECT') AS can_select",
        [tables, role],
      );
      expect(rows).toEqual(tables.map((table_name) => ({ table_name, can_select: false })));
    }
  });
});
