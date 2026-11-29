/** Exercise the console gate and the development password session in a browser. */
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

test("redirects guests to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in to Canopy" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
});

test("signs in with a development account and closes the console on sign-out", async ({ page }) => {
  let email = process.env.BINDU_DEV_EMAIL;
  let password = process.env.BINDU_DEV_PASS;
  const authUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const localAuth = authUrl && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(authUrl).hostname);
  const admin = localAuth && serviceKey ? createClient(authUrl, serviceKey).auth.admin : null;
  let testUserId: string | undefined;

  if ((!email || !password) && admin) {
    email = `canopy-${randomUUID()}@example.com`;
    password = randomUUID();
    const { data, error } = await admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    testUserId = data.user?.id;
  }

  if (!email || !password) {
    throw new Error("Set the dev account credentials or provide a local Supabase service key.");
  }

  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/3100\/$/);
    await expect(page.getByRole("heading", { name: "Canopy", exact: true })).toBeVisible();

    await page.reload();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/sign-in$/);
  } finally {
    if (testUserId) {
      const result = await admin?.deleteUser(testUserId);
      if (result?.error) throw result.error;
    }
  }
});
