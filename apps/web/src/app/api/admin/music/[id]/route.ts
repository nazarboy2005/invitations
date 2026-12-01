import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@taklifnoma/database";
import {
  requireAdminMutation,
  recordAdminChange,
  adminError,
} from "@/server/admin";
import { ApiError, privateHeaders, readJson } from "@/server/api";
import { CLASSICAL_MUSIC } from "@/modules/studio/classical-music";
import { CATALOG_PREVIEW_MUSIC } from "@/modules/catalog/catalog-music";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireAdminMutation(request);
    const { id } = await params;
    const bundled =
      id === CATALOG_PREVIEW_MUSIC.id
        ? { ...CATALOG_PREVIEW_MUSIC, id: CATALOG_PREVIEW_MUSIC.id }
        : CLASSICAL_MUSIC.find((track) => track.id === id);
    if (!bundled) z.uuid().parse(id);
    const input = z
      .object({
        title: z.string().trim().min(1).max(160).optional(),
        active: z.boolean().optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0)
      .parse(await readJson(request, 5000));
    if (bundled) {
      if (input.active === undefined || input.title !== undefined)
        throw new ApiError(400, "INVALID_MUSIC_UPDATE", "O‘zgarish noto‘g‘ri.");
      const active = input.active;
      const track = await getDb().begin(async (tx) => {
        const [before] = await tx`
          SELECT active,deleted_at FROM catalog_music_overrides WHERE track_id=${id} FOR UPDATE`;
        if (before?.deleted_at)
          throw new ApiError(404, "NOT_FOUND", "Musiqa topilmadi.");
        const [updated] = await tx`
          INSERT INTO catalog_music_overrides(track_id,active)
          VALUES(${id},${active})
          ON CONFLICT(track_id) DO UPDATE SET active=EXCLUDED.active,updated_at=now()
          RETURNING track_id,active`;
        await recordAdminChange(
          tx,
          user.id,
          "music.update",
          id,
          { active: before?.active ?? true },
          { active: updated.active },
        );
        return { id, title: bundled.filename, active: updated.active };
      });
      return NextResponse.json({ track }, { headers: privateHeaders });
    }
    const track = await getDb().begin(async (tx) => {
      const [before] =
        await tx`SELECT title,active FROM catalog_music_tracks WHERE id=${id} AND deleted_at IS NULL FOR UPDATE`;
      if (!before) throw new ApiError(404, "NOT_FOUND", "Musiqa topilmadi.");
      const [updated] = await tx`
      UPDATE catalog_music_tracks
      SET title=COALESCE(${input.title ?? null},title),
          active=COALESCE(${input.active ?? null},active), updated_at=now()
      WHERE id=${id} AND deleted_at IS NULL
      RETURNING id,title,active,position,created_at`;
      await recordAdminChange(tx, user.id, "music.update", id, before, {
        title: updated.title,
        active: updated.active,
      });
      return updated;
    });
    return NextResponse.json({ track }, { headers: privateHeaders });
  } catch (error) {
    return adminError(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireAdminMutation(request);
    const { id } = await params;
    const bundled =
      id === CATALOG_PREVIEW_MUSIC.id ||
      CLASSICAL_MUSIC.some((track) => track.id === id);

    if (bundled) {
      const bundledTrack =
        id === CATALOG_PREVIEW_MUSIC.id
          ? CATALOG_PREVIEW_MUSIC
          : CLASSICAL_MUSIC.find((track) => track.id === id)!;
      const [usage] = await getDb()`
        SELECT EXISTS(
          SELECT 1 FROM invitations
          WHERE data->'music'->>'url'=${bundledTrack.url}
        ) AS referenced`;
      await getDb().begin(async (tx) => {
        const [before] = await tx`
          SELECT active,deleted_at FROM catalog_music_overrides
          WHERE track_id=${id} FOR UPDATE`;
        if (before?.deleted_at)
          throw new ApiError(404, "NOT_FOUND", "Musiqa topilmadi.");
        await tx`
          INSERT INTO catalog_music_overrides(track_id,active,deleted_at)
          VALUES(${id},false,now())
          ON CONFLICT(track_id) DO UPDATE
          SET active=false,deleted_at=now(),updated_at=now()`;
        await recordAdminChange(
          tx,
          user.id,
          "music.delete",
          id,
          { active: before?.active ?? true },
          {
            deleted: true,
            source: "bundled",
            retainedForInvitations: usage.referenced,
          },
        );
      });
      return NextResponse.json(
        {
          deleted: true,
          source: "bundled",
          retainedForInvitations: usage.referenced,
        },
        { headers: privateHeaders },
      );
    }

    z.uuid().parse(id);
    const result = await getDb().begin(async (tx) => {
      const [track] = await tx`
        SELECT t.id,t.title,t.asset_id,a.object_key,a.url,a.owner_id
        FROM catalog_music_tracks t
        JOIN media_assets a ON a.id=t.asset_id
        WHERE t.id=${id} AND t.deleted_at IS NULL
        FOR UPDATE OF t,a`;
      if (!track) throw new ApiError(404, "NOT_FOUND", "Musiqa topilmadi.");
      const [usage] = await tx`
        SELECT EXISTS(
          SELECT 1 FROM invitations i
          WHERE i.data->'music'->>'assetId'=${String(track.asset_id)}
             OR i.data->'music'->>'url'=${track.url}
        ) AS referenced`;
      await recordAdminChange(
        tx,
        user.id,
        "music.delete",
        id,
        { title: track.title, assetId: track.asset_id },
        { deleted: true, retainedForInvitations: usage.referenced },
      );
      if (usage.referenced) {
        await tx`UPDATE catalog_music_tracks SET deleted_at=now(),updated_at=now() WHERE id=${id}`;
        return {
          retainedForInvitations: true,
          objectKey: null,
          cleanupJobId: null,
        };
      }

      await tx`DELETE FROM catalog_music_tracks WHERE id=${id}`;
      await tx`DELETE FROM media_assets WHERE id=${track.asset_id}`;
      const [job] = await tx`
        INSERT INTO jobs(type,payload,idempotency_key,available_at)
        VALUES('media-cleanup',${tx.json({ key: track.object_key, ownerId: track.owner_id })},${`admin-music-delete:${track.asset_id}`},now())
        ON CONFLICT(idempotency_key) DO UPDATE
        SET status='queued',available_at=now(),completed_at=NULL
        RETURNING id`;
      return {
        retainedForInvitations: false,
        objectKey: track.object_key,
        cleanupJobId: job.id,
      };
    });

    if (result.cleanupJobId && result.objectKey) {
      try {
        const { removeMedia } = await import("@/server/storage");
        await removeMedia(result.objectKey);
        await getDb()`
          UPDATE jobs SET status='completed',completed_at=now()
          WHERE id=${result.cleanupJobId}`;
      } catch {
        // The queued media-cleanup job retries if object storage is unavailable.
      }
    }
    return NextResponse.json(
      {
        deleted: true,
        source: "uploaded",
        retainedForInvitations: result.retainedForInvitations,
      },
      { headers: privateHeaders },
    );
  } catch (error) {
    return adminError(error);
  }
}
