import { createHmac, timingSafeEqual } from "node:crypto";

function signatureFor(slug: string, secret: string) {
  return createHmac("sha256", secret)
    .update(`fotiha-brand-click:v1:${slug}`)
    .digest("base64url");
}

export function invitationBrandClickUrl(slug: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return "/templates";
  return `/go/${encodeURIComponent(slug)}?sig=${encodeURIComponent(signatureFor(slug, secret))}`;
}

export function verifyInvitationBrandClick(slug: string, candidate: string | null) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32 || !candidate || !/^[A-Za-z0-9_-]{43}$/.test(candidate))
    return false;
  const expected = Buffer.from(signatureFor(slug, secret));
  const actual = Buffer.from(candidate);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
