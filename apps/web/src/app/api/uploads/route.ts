import { templateById } from "@taklifnoma/contracts";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "@taklifnoma/database";
import { authenticatedUser } from "@/server/invitations";
import { verifySameOrigin } from "@/server/auth";
import { ApiError, apiError, privateHeaders, readJson } from "@/server/api";
import { presignMedia, mediaObjectKey } from "@/server/storage";
import { requireAdminMutation } from "@/server/admin";
import { invitationRequestActor } from "@/server/admin-invitation-access";
import {
  assertMediaBudget,
  cleanupAbandonedMedia,
} from "@/server/media-policy";
import { enforceRateLimit } from "@/server/rate-limit";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const actor = await authenticatedUser();
    const target = request.headers.get("x-admin-invitation");
    const user = target
      ? (await invitationRequestActor(request, target, actor)).owner
      : actor;
    const assets = await getDb()`
      SELECT id, url, filename, created_at
      FROM media_assets
      WHERE owner_id=${user.id}
        AND status='ready'
        AND mime_type LIKE 'audio/%'
      ORDER BY created_at DESC
      LIMIT 100`;
    return NextResponse.json(
      {
        assets: assets.map((asset) => ({
          id: asset.id,
          url: asset.url,
          filename: asset.filename,
          createdAt: asset.created_at,
        })),
      },
      { headers: privateHeaders },
    );
  } catch (e) {
    return apiError(e);
  }
}

const inputSchema = z
  .object({
    filename: z.string().min(1).max(200),
    size: z
      .number()
      .int()
      .min(16)
      .max(15 * 1024 * 1024),
    contentType: z.union([
      z.enum(["image/png", "image/jpeg", "image/webp"]),
      z
        .string()
        .trim()
        .max(100)
        .regex(/^audio\/[a-z0-9][a-z0-9.+-]*$/i),
    ]),
    kind: z.enum(["image", "audio"]),
    draftId: z.uuid().optional(),
    catalog: z.boolean().optional(),
  })
  .strict();
export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const actor = await authenticatedUser();
    await enforceRateLimit({
      scope: "media-prepare",
      identity: actor.id,
      maximum: 30,
      windowSeconds: 60,
    });
    const input = inputSchema.parse(await readJson(request, 5000));
    const access = input.draftId
      ? await invitationRequestActor(request, input.draftId, actor, true)
      : { owner: actor, admin: undefined };
    const user = access.owner;
    if (input.catalog && access.admin)
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Kutubxona audiosi foydalanuvchi kontekstida yuklanmaydi.",
      );
    if (input.catalog && (!user.isAdmin || input.kind !== "audio"))
      throw new ApiError(403, "FORBIDDEN", "Administrator huquqi kerak.");
    if (input.catalog) {
      await requireAdminMutation(request);
      if (input.draftId)
        throw new ApiError(
          400,
          "INVALID_INPUT",
          "Kutubxona audiosi taklifnomaga biriktirilmaydi.",
        );
    }
    if (!input.catalog && !input.draftId)
      throw new ApiError(
        400,
        "INVALID_DRAFT",
        "Qoralama identifikatori kerak.",
      );
    if (!input.contentType.startsWith(input.kind + "/"))
      throw new ApiError(400, "INVALID_FILE", "Fayl turini tekshiring.");
    const existing = input.draftId
      ? await getDb()`SELECT owner_id,status,template_id,identity_locked_at,edit_deadline_at FROM invitations WHERE id=${input.draftId}`
      : [];
    if (
      existing[0] &&
      (existing[0].owner_id !== user.id ||
        existing[0].status === "deleted" ||
        templateById(existing[0].template_id)?.format === "image" ||
        ((existing[0].status === "published" ||
          existing[0].identity_locked_at) &&
          (!existing[0].edit_deadline_at ||
            new Date(existing[0].edit_deadline_at) <= new Date())))
    )
      throw new ApiError(
        403,
        "UPLOAD_FORBIDDEN",
        "Bu taklifnomaga fayl yuklash mumkin emas.",
      );
    // Keep expiry cleanup bounded; storage errors must not prevent a normal upload.
    await cleanupAbandonedMedia(user.id).catch(() => {});
    const extension =
      input.kind === "audio"
        ? "audio"
        : {
            "image/png": "png",
            "image/jpeg": "jpg",
            "image/webp": "webp",
          }[input.contentType];
    const id = randomUUID(),
      key = mediaObjectKey(
        input.catalog
          ? `platform-music/${id}.${extension}`
          : `creators/${user.id}/${input.draftId}/${id}.${extension}`,
      ),
      url = `/api/media/${id}`,
      mime =
        input.contentType === "audio/x-m4a" ? "audio/mp4" : input.contentType;
    const uploadUrl = key.startsWith("local/")
      ? `/api/uploads/${id}/content`
      : await presignMedia(key, mime, input.size);
    // A public media asset is only anonymously readable when currently referenced
    // by its owner's published invitation; drafts remain authenticated.
    await getDb().begin(async (tx) => {
      await assertMediaBudget(tx, user.id, input.size, { preparing: true });
      await tx`INSERT INTO media_assets(id,owner_id,draft_id,object_key,url,filename,mime_type,size_bytes,visibility,status) VALUES(${id},${user.id},${input.draftId ?? null},${key},${url},${input.filename},${mime},${input.size},'public','pending')`;
    });
    return NextResponse.json(
      {
        upload: {
          id,
          url: uploadUrl,
          headers: { "Content-Type": mime },
          completeUrl: `/api/uploads/${id}/complete`,
        },
      },
      { status: 201, headers: privateHeaders },
    );
  } catch (e) {
    return apiError(e);
  }
}
