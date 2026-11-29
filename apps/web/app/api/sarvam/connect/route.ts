/** Register Canopy and redirect the signed-in supervisor to Sarvam OAuth. */
import { randomUUID } from "node:crypto";
import { authorizeSarvam, type SarvamOAuthState } from "@canopy/sarvam";
import { NextResponse } from "next/server";
import { requireSupervisor } from "../../../../lib/auth";
import { repository } from "../../../../lib/canopy";
import { oauthCookie, oauthKey, sealConnection } from "../../../../lib/sarvam-connect";

export async function POST(request: Request) {
  const supervisor = await requireSupervisor();
  const origin = process.env.CANOPY_PUBLIC_URL ?? new URL(request.url).origin;
  const agents = new URL("/agents", origin);
  const key = oauthKey();
  const local = process.env.NODE_ENV === "development" && /^(localhost|127\.0\.0\.1)$/.test(agents.hostname);
  if (!repository() || !key || (agents.protocol !== "https:" && !local) || request.headers.get("origin") !== agents.origin) {
    return NextResponse.redirect(new URL("?error=mcp-config", agents), 303);
  }

  const connection: SarvamOAuthState = {
    state: randomUUID(),
    redirectUrl: new URL("/api/sarvam/callback", origin).toString(),
  };
  try {
    const { url } = await authorizeSarvam(connection);
    if (!url || !connection.verifier) throw new Error("Sarvam did not offer PKCE authorization");
    const response = NextResponse.redirect(url, 303);
    response.cookies.set(oauthCookie, sealConnection({ connection, expiresAt: Date.now() + 600_000 }, key, supervisor.sub), {
      sameSite: "lax", httpOnly: true, secure: agents.protocol === "https:",
      path: "/api/sarvam/callback", maxAge: 600,
    });
    return response;
  } catch {
    return NextResponse.redirect(new URL("?error=mcp-connect", agents), 303);
  }
}
