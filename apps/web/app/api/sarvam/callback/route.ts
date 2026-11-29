/** Verify the Sarvam callback and save the supervisor's encrypted credentials. */
import { authorizeSarvam, type SarvamOAuthState } from "@canopy/sarvam";
import { type NextRequest, NextResponse } from "next/server";
import { requireSupervisor } from "../../../../lib/auth";
import { repository } from "../../../../lib/canopy";
import { connectionExpiry, oauthCookie, oauthKey, openConnection, sealConnection } from "../../../../lib/sarvam-connect";

export async function GET(request: NextRequest) {
  const supervisor = await requireSupervisor();
  const origin = process.env.CANOPY_PUBLIC_URL ?? request.nextUrl.origin;
  const agents = new URL("/agents", origin);

  let status = "?error=mcp-connect";
  try {
    const key = oauthKey();
    const db = repository();
    const sealed = request.cookies.get(oauthCookie)?.value;
    const code = request.nextUrl.searchParams.get("code");
    if (!key || !db || !sealed || !code) throw new Error("The OAuth callback is incomplete");
    const { connection, expiresAt } = openConnection<{ connection: SarvamOAuthState; expiresAt: number }>(
      sealed, key, supervisor.sub,
    );
    if (Date.now() >= expiresAt || connection.state !== request.nextUrl.searchParams.get("state")) {
      throw new Error("The OAuth callback does not match the session");
    }
    const result = await authorizeSarvam(connection, code);
    if (result.result !== "AUTHORIZED" || !connection.tokens?.access_token) throw new Error("Sarvam did not issue credentials");

    delete connection.verifier;
    await db.writeMcpConnection(supervisor.sub, sealConnection(connection, key, supervisor.sub), connectionExpiry(connection));
    status = "?connected=1";
  } catch {
    // The Agents page keeps the manual linking instructions available.
  }
  const response = NextResponse.redirect(new URL(status, agents), 303);
  response.cookies.set(oauthCookie, "", { path: "/api/sarvam/callback", maxAge: 0 });
  return response;
}
