import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@taklifnoma/database";
import {
  requireAdmin,
  requireAdminMutation,
  recordAdminChange,
  adminError,
} from "@/server/admin";
import { ApiError, privateHeaders, readJson } from "@/server/api";
import { CLASSICAL_MUSIC } from "@/modules/studio/classical-music";
import { CATALOG_PREVIEW_MUSIC } from "@/modules/catalog/catalog-music";

export async function GET() {
  try {
    await requireAdmin();
    const dbTracks = await getDb()`
      SELECT t.id, t.title, t.active, t.position, t.created_at,
             a.id AS asset_id, a.filename AS original_filename, a.url,
             a.size_bytes, a.mime_type, a.status
      FROM catalog_music_tracks t
      JOIN media_assets a ON a.id=t.asset_id
      WHERE t.deleted_at IS NULL
      ORDER BY t.position, t.created_at DESC`;
    const overrides = await getDb()`
      SELECT track_id, active, deleted_at FROM catalog_music_overrides`;
    const activeById = new Map(
      overrides.map((row) => [row.track_id, row.active]),
    );
    const deletedIds = new Set(
      overrides.filter((row) => row.deleted_at).map((row) => row.track_id),
    );
    const tracks = [
      ...(!deletedIds.has(CATALOG_PREVIEW_MUSIC.id)
        ? [
            {
              id: CATALOG_PREVIEW_MUSIC.id,
              title: CATALOG_PREVIEW_MUSIC.filename,
              active: activeById.get(CATALOG_PREVIEW_MUSIC.id) ?? true,
              position: -1,
              created_at: null,
              asset_id: null,
              original_filename: "Fotiha katalog treki · Piano",
              size_bytes: null,
              url: CATALOG_PREVIEW_MUSIC.url,
              source: "bundled" as const,
            },
          ]
        : []),
      ...CLASSICAL_MUSIC.filter((track) => !deletedIds.has(track.id)).map(
        (track, position) => ({
          id: track.id,
          title: track.filename,
          active: activeById.get(track.id) ?? true,
          position,
          created_at: null,
          asset_id: null,
          original_filename: `${track.performer} · ${track.instrument}`,
          size_bytes: null,
          url: track.url,
          source: "bundled" as const,
        }),
      ),
      ...dbTracks.map((track) => ({ ...track, source: "uploaded" as const })),
    ];
    return NextResponse.json({ tracks }, { headers: privateHeaders });
  } catch (error) {
    return adminError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAdminMutation(request);
    const input = z
      .object({ assetId: z.uuid(), title: z.string().trim().min(1).max(160) })
      .strict()
      .parse(await readJson(request, 5000));
    const track = await getDb().begin(async (tx) => {
      const [asset] = await tx`
      SELECT id FROM media_assets
      WHERE id=${input.assetId} AND owner_id=${user.id} AND draft_id IS NULL
        AND status='ready' AND mime_type LIKE 'audio/%'
        AND (object_key LIKE 'verified/platform-music/%' OR object_key LIKE 'local/verified/platform-music/%' OR object_key LIKE 'local/platform-music/%') FOR UPDATE`;
      if (!asset)
        throw new ApiError(404, "MUSIC_ASSET_NOT_FOUND", "Audio topilmadi.");
      const [existing] =
        await tx`SELECT id FROM catalog_music_tracks WHERE asset_id=${input.assetId}`;
      if (existing)
        throw new ApiError(
          409,
          "MUSIC_EXISTS",
          "Bu audio kutubxonaga qo‘shilgan.",
        );
      const [position] = await tx`
      SELECT COALESCE(max(position), -1)::int + 1 AS next
      FROM catalog_music_tracks`;
      const [created] = await tx`
      INSERT INTO catalog_music_tracks(asset_id,title,position)
      VALUES(${input.assetId},${input.title},${position.next})
      RETURNING id,title,active,position,created_at`;
      await recordAdminChange(tx, user.id, "music.create", created.id, null, {
        title: created.title,
        active: created.active,
        assetId: input.assetId,
      });
      return created;
    });
    return NextResponse.json(
      { track },
      { status: 201, headers: privateHeaders },
    );
  } catch (error) {
    return adminError(error);
  }
}
