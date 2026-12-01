import { NextResponse } from "next/server";
import { getDb } from "@taklifnoma/database";
import { ApiError } from "@/server/api";
import { clientAddress, enforceRateLimit } from "@/server/rate-limit";
import { verifyInvitationBrandClick } from "@/server/brand-click-signature";
import { isTemplateDocument } from "@/lib/public-asset";

export const runtime = "nodejs";

function tashkentDateKey() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function cameFromInvitation(request: Request, slug: string) {
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    const source = new URL(referer);
    const destination = new URL(request.url);
    const fetchSite = request.headers.get("sec-fetch-site");
    const fetchMode = request.headers.get("sec-fetch-mode");
    const fetchDestination = request.headers.get("sec-fetch-dest");
    return isTemplateDocument(source.href, destination.origin) &&
      fetchSite === "same-origin" &&
      fetchMode === "navigate" &&
      fetchDestination === "document" &&
      verifyInvitationBrandClick(slug, destination.searchParams.get("sig"));
  } catch {
    return false;
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const destination = NextResponse.redirect(new URL("/templates", request.url), 302);
  destination.headers.set("Cache-Control", "no-store, private");
  destination.headers.set("Referrer-Policy", "no-referrer");

  const { slug } = await params;
  if (!/^[0-9A-Za-z]{6}$/.test(slug) || !cameFromInvitation(request, slug))
    return destination;

  try {
    const [invitation] = await getDb()`
    SELECT id FROM invitations WHERE slug=${slug} AND status='published'
    `;
    if (!invitation) return destination;

    const address = clientAddress(request);
    await enforceRateLimit({
      scope: "brand-click-invitation",
      identity: `${invitation.id}:${address}`,
      maximum: 60,
      windowSeconds: 60,
    });
    await enforceRateLimit({
      scope: "brand-click-address",
      identity: address,
      maximum: 240,
      windowSeconds: 60,
    });

    await getDb()`
      INSERT INTO invitation_brand_clicks(invitation_id,click_date,click_count)
      SELECT id,${tashkentDateKey()}::date,1
      FROM invitations WHERE id=${invitation.id} AND status='published'
      ON CONFLICT(invitation_id,click_date) DO UPDATE
        SET click_count=invitation_brand_clicks.click_count+1
    `;
  } catch (error) {
    // Rate limits and analytics outages must not block the guest's destination.
    if (!(error instanceof ApiError && error.status === 429)) {
      console.error("Invitation brand click could not be recorded.");
    }
  }

  return destination;
}
