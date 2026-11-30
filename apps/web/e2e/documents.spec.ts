/** Exercise the public bill upload and the signed-in viewer against private local Storage. */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import AxeBuilder from "@axe-core/playwright";
import { documentPhotoMaxBytes } from "@canopy/core";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

test("shares an expiring bill link, reads the uploaded photo, and only shows it to a supervisor", async ({
  browser, page, request,
}, testInfo) => {
  test.setTimeout(60_000);
  const authUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  test.skip(!authUrl?.startsWith("http://127.0.0.1:"), "The upload workflow requires disposable local Supabase Storage.");
  if (!authUrl || !serviceKey) throw new Error("Local Supabase keys are required for the document workflow");

  const db = createClient(authUrl, serviceKey);
  const password = randomUUID();
  const email = `canopy-bill-${randomUUID()}@example.com`;
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error("Unable to provision a local supervisor");
  const supervisorId = data.user.id;
  const interaction = `synthetic/${randomUUID()}`;
  const jobId = randomUUID();
  const submissions: { idempotencyKey: string | string[] | undefined; hasBillSchema: boolean }[] = [];
  const extracted = { bill_number: "CW-002031", amount_due_inr: 842.5, due_date: "2026-12-20" };
  let completed = false;

  const mock = createServer(async (incoming, outgoing) => {
    if (incoming.headers["api-subscription-key"] !== "local-document-fixture") {
      outgoing.writeHead(401).end();
      return;
    }
    outgoing.setHeader("content-type", "application/json");
    if (incoming.method === "POST" && incoming.url === "/doc-ai/v1/job/extract") {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(chunk);
      submissions.push({
        idempotencyKey: incoming.headers["idempotency-key"],
        hasBillSchema: Buffer.concat(chunks).includes('"amount_due_inr"'),
      });
      outgoing.writeHead(201).end(JSON.stringify({ job_id: jobId, status: "pending" }));
    } else if (incoming.url === `/doc-ai/v1/job/${jobId}/status`) {
      outgoing.end(JSON.stringify({ job_id: jobId, status: completed ? "completed" : "running" }));
    } else if (incoming.url === `/doc-ai/v1/job/${jobId}/results`) {
      outgoing.end(JSON.stringify({ result: extracted, annotations: {
        bill_number: { confidence: 0.99 }, amount_due_inr: { confidence: 0.97 }, due_date: { confidence: 0.94 },
      } }));
    } else {
      outgoing.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    mock.once("error", reject);
    mock.listen(3104, "127.0.0.1", resolve);
  });

  const caller = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mobile = await caller.newPage();
  const toolHeaders = { Authorization: "Bearer local-tool-fixture-secret" };
  const cronHeaders = { Authorization: "Bearer local-document-cron-fixture-secret" };
  const toolInput = { interaction_id: interaction };
  try {
    expect((await request.post("/api/tools/request_document", { data: toolInput })).status()).toBe(401);
    expect((await request.post("/api/tools/request_document", { data: {}, headers: toolHeaders })).status()).toBe(400);
    expect((await request.post("/api/cron/documents")).status()).toBe(401);
    const create = await request.post("/api/tools/request_document", { data: toolInput, headers: toolHeaders });
    expect(create.ok()).toBe(true);
    const created = await create.json();
    expect(created).toMatchObject({ status: "awaiting_upload" });
    expect(created).not.toHaveProperty("upload_url");
    const duplicate = await request.post("/api/tools/request_document", { data: toolInput, headers: toolHeaders });
    expect(await duplicate.json()).toEqual(created);

    const { data: entry, error: lookupError } = await db.from("documents").select("id")
      .eq("interaction_id", interaction).single();
    if (lookupError || !entry) throw new Error("Unable to find fixture document request");

    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL("/");
    await page.getByRole("link", { name: "Documents" }).click();
    await expect(page.getByRole("heading", { name: "Documents", exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "QR code for the caller’s upload link" })).toBeVisible();
    const upload = await page.getByRole("link", { name: "Open upload link" }).getAttribute("href");
    if (!upload) throw new Error("The supervisor did not receive an upload link");

    const view = await mobile.goto(upload);
    expect(view?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(view?.headers()["cache-control"]).toContain("no-store");
    expect((await new AxeBuilder({ page: mobile }).analyze()).violations).toEqual([]);

    const fixture = await caller.newPage();
    await fixture.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
      <main style="padding:22px;background:#fcfcf9;color:#192722;font:16px system-ui;border:1px solid #ccd5cf">
        <strong style="font-size:20px">Clearwater Utilities</strong>
        <p style="margin:2px 0 16px;color:#41594c">Domestic water service</p>
        <div style="border-top:1px solid #b0c0b6;padding-top:12px">Bill reference CW-002031</div>
        <p style="margin:16px 0 2px">Amount due</p><strong style="font-size:24px">₹842.50</strong>
        <p style="margin-bottom:0">Pay by 20 December 2026</p>
      </main>`);
    const bill = await fixture.locator("main").screenshot();
    await fixture.close();
    const oversized = Buffer.concat([bill, Buffer.alloc(documentPhotoMaxBytes + 1 - bill.length)]);
    await mobile.getByLabel("Select a photo").setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: oversized });
    await mobile.getByRole("button", { name: "Upload photo" }).click();
    await expect(mobile.getByRole("alert")).toHaveText("Choose a JPG or PNG photo under 4 MB.");

    const maxSizedPhoto = oversized.subarray(0, documentPhotoMaxBytes);
    await mobile.getByLabel("Select a photo").setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: maxSizedPhoto });
    await mobile.getByRole("button", { name: "Upload photo" }).click();
    await expect(mobile.getByRole("heading", { name: "Photo received" })).toBeVisible();
    await expect(mobile.getByLabel("Select a photo")).toHaveCount(0);

    const noAuth = await request.get(`/api/documents/${entry.id}/image`, { maxRedirects: 0 });
    expect(noAuth.status()).toBe(307);
    expect(noAuth.headers().location).toBe("/sign-in");
    const noStorage = await request.get(`${authUrl}/storage/v1/object/public/call-documents/${entry.id}`);
    expect(noStorage.ok()).toBe(false);
    const badToken = await request.post(new URL("invalid/upload", upload).href);
    expect(badToken.status()).toBe(404);
    const replay = await request.post(`${upload}/upload`, {
      multipart: { photo: { name: "replay.png", mimeType: "image/png", buffer: bill } }, maxRedirects: 0,
    });
    expect(replay.status()).toBe(303);

    const result = async () => request.post("/api/tools/get_document_result", { data: toolInput, headers: toolHeaders });
    expect(await (await result()).json()).toEqual({ status: "pending" });
    await expect.poll(() => submissions.length).toBe(1);
    expect(submissions).toEqual([{ idempotencyKey: entry.id, hasBillSchema: true }]);
    completed = true;
    await expect.poll(async () => {
      const cron = await request.post("/api/cron/documents", { headers: cronHeaders });
      expect(cron.ok()).toBe(true);
      return (await (await result()).json()).status;
    }, { timeout: 15_000, intervals: [1_000] }).toBe("ready");
    expect(await (await result()).json()).toEqual({
      status: "ready", document_bill_number: extracted.bill_number,
      document_amount_due_inr: "842.5", document_due_date: extracted.due_date,
    });

    const privateImage = await page.request.get(`/api/documents/${entry.id}/image`);
    expect(privateImage.ok()).toBe(true);
    expect(privateImage.headers()["cache-control"]).toContain("no-store");
    expect(privateImage.headers()["content-type"]).toBe("image/png");
    expect((await privateImage.body()).equals(maxSizedPhoto)).toBe(true);

    const agent = await db.from("agents").insert({
      name: "Utilities fixture agent", sarvam_agent_id: `synthetic-${randomUUID()}`,
    }).select("id").single();
    if (agent.error) throw new Error("Could not create the fixture agent");
    const call = await db.from("calls").insert({
      agent_id: agent.data.id, sarvam_call_id: randomUUID(), sarvam_interaction_id: interaction,
      phone_number: "+12025550126", outcome: "connected", finished_at: new Date().toISOString(),
    }).select("id").single();
    if (call.error) throw new Error("Could not create the fixture call");

    await page.goto(`/documents?id=${entry.id}`);
    await expect(page.getByRole("link", { name: "Open call record" })).toHaveAttribute("href", `/?call=${call.data.id}`);
    await expect(page.getByRole("cell", { name: "97%" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "₹842.50" })).toBeVisible();
    const image = page.getByRole("img", { name: "Bill photo shared by the caller" });
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("document-viewer.png") });

    const expired = await db.from("documents").update({ expires_at: "2000-01-01T00:00:00Z" }).eq("id", entry.id);
    if (expired.error) throw new Error("Could not expire the fixture link");
    await mobile.goto(upload);
    await expect(mobile.getByRole("heading", { name: "Link unavailable" })).toBeVisible();
  } finally {
    await caller.close();
    await new Promise<void>((resolve, reject) => mock.close((closeError) => closeError ? reject(closeError) : resolve()));
    await db.auth.admin.deleteUser(supervisorId);
  }
});
