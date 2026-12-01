import { NextResponse } from "next/server";
import { getDb } from "@taklifnoma/database";
import { apiError, privateHeaders } from "@/server/api";
import { CLASSICAL_MUSIC } from "@/modules/studio/classical-music";
import { CATALOG_PREVIEW_MUSIC } from "@/modules/catalog/catalog-music";

export async function GET() {
  try {
    const db = getDb();
    const [tracks, overrides] = await Promise.all([
      db`
      SELECT t.id, a.id AS asset_id, a.url, t.title
      FROM catalog_music_tracks t
      JOIN media_assets a ON a.id=t.asset_id
      WHERE t.active=true AND t.deleted_at IS NULL AND a.status='ready'
      ORDER BY t.position, t.created_at, t.id`,
      db`
      SELECT track_id FROM catalog_music_overrides WHERE active=false OR deleted_at IS NOT NULL`,
    ]);
    const hidden = new Set(overrides.map((row) => row.track_id));
    return NextResponse.json(
      {
        tracks: [
          ...(!hidden.has(CATALOG_PREVIEW_MUSIC.id)
            ? [{ ...CATALOG_PREVIEW_MUSIC, assetId: null }]
            : []),
          ...CLASSICAL_MUSIC.filter((track) => !hidden.has(track.id)).map(
            (track) => ({ ...track, assetId: null }),
          ),
          ...tracks.map((track) => ({
            id: track.id,
            assetId: track.asset_id,
            url: track.url,
            filename: track.title,
            composer: "",
            performer: "",
            instrument: "",
            durationSeconds: null,
            license: "",
            attribution: "",
            sourceUrl: "",
            licenseUrl: "",
          })),
        ],
      },
      { headers: privateHeaders },
    );
  } catch (error) {
    return apiError(error);
  }
}
