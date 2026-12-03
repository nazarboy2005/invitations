import { createHash } from "node:crypto";
import type { Invitation, Locale } from "@taklifnoma/contracts";
import { coverStorage } from "./cover-storage";

/** Private, encrypted final exports shared by Telegram and owned downloads. */
export async function staticImageArtifact(
  invitation: Invitation,
  locale: Locale,
  qrUrl: string,
  render: () => Promise<Buffer>,
) {
  const key = createHash("sha256")
    .update(
      JSON.stringify({
        version: "paper-export-1",
        invitation: { ...invitation, imageExportedAt: undefined },
        locale,
        qrUrl,
      }),
    )
    .digest("hex");
  const storage = coverStorage("paper-invitations/v1");
  const cached = await storage?.read(key);
  if (cached) return cached;
  const bytes = await render();
  await storage?.write(key, bytes);
  return bytes;
}
