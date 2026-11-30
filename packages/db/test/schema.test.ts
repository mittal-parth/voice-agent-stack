/** Apply the migration chain and check database guarantees against PostgreSQL. */
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agents, calls, documents } from "../src/schema";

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
    await expect(client.exec("TRUNCATE calls CASCADE")).rejects.toMatchObject({ code: "55000" });

    const [stored] = await db.select().from(calls).where(eq(calls.id, call.id));
    expect(stored).toMatchObject(record);
  });

  it("denies direct access to app tables from Supabase client roles", async () => {
    const tables = ["agents", "contacts", "calls", "call_events", "oauth_tokens", "settings", "callbacks", "compliance_decisions",
      "call_audits", "contact_suppressions", "dial_lists", "documents"];
    for (const role of ["anon", "authenticated"]) {
      const { rows } = await client.query<{ table_name: string; can_select: boolean }>(
        "SELECT unnest($1::text[]) AS table_name, has_table_privilege($2, unnest($1::text[]), 'SELECT') AS can_select",
        [tables, role],
      );
      expect(rows).toEqual(tables.map((table_name) => ({ table_name, can_select: false })));
    }
  });
});

it("records blocked decisions, enforces the reserved attempt cap, and applies an opt-out once", async () => {
  const [agent] = await db.insert(agents).values({ name: "Policy agent", sarvamAgentId: "policy-agent" }).returning();
  const phone = "+12025550187";
  const now = new Date("2026-07-01T06:30:00Z");
  const record = (at: Date, reserve = true) => client.query<{ allowed: boolean; reason: string }>(
    `SELECT allowed, reason FROM record_compliance_decision(
      $1,$2,'+911601234567','call_now',$3,'Asia/Kolkata','{"maxAttemptsPerDay":1}',
      'clear',true,'Within calling policy',$4
    )`, [agent.id, phone, at.toISOString(), reserve],
  );

  expect((await record(now, false)).rows).toMatchObject([{ allowed: true }]);
  const parallel = await Promise.all([record(now), record(now)]);
  expect(parallel.flatMap(({ rows }) => rows).map(({ allowed }) => allowed).sort()).toEqual([false, true]);
  expect((await record(now)).rows[0].reason).toMatch(/attempt limit/);
  expect((await record(new Date("2026-07-02T06:30:00Z"))).rows).toMatchObject([{ allowed: true }]);

  const [call] = await db.insert(calls).values({
    agentId: agent.id, sarvamCallId: "opt-out-attempt", phoneNumber: phone, finishedAt: now, outcome: "connected",
  }).returning();
  await client.query("SELECT record_call_audit($1,1,true,'[]')", [call.id]);
  await client.query("SELECT record_call_audit($1,1,false,'[]')", [call.id]);
  expect((await record(new Date("2026-07-03T06:30:00Z"))).rows).toEqual([
    { allowed: false, reason: "Caller opted out of future calls" },
  ]);
  expect((await client.query("SELECT opted_out FROM call_audits WHERE call_id = $1", [call.id])).rows)
    .toEqual([{ opted_out: true }]);
  expect((await client.query("SELECT allowed FROM compliance_decisions WHERE phone_number = $1", [phone])).rows)
    .toHaveLength(6);
});

describe("document requests", () => {
  it("persists one upload request per interaction with upload disabled for public roles", async () => {
    const interactionId = "synthetic/bill-1";
    const record = { interactionId, expiresAt: new Date("2026-03-01T09:15:00Z") };
    const [stored] = await db.insert(documents).values(record).returning();
    expect(stored).toMatchObject({ ...record, status: "awaiting_upload", providerJobId: null });
    await expect(db.insert(documents).values(record)).rejects.toMatchObject({ cause: { code: "23505" } });

    const { rows } = await client.query(
      "SELECT has_table_privilege('authenticated', 'public.documents', 'INSERT') AS client_insert, has_table_privilege('service_role', 'public.documents', 'INSERT') AS server_insert",
    );
    expect(rows).toEqual([{ client_insert: false, server_insert: true }]);
  });
});
