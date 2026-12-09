import { getSupabaseClient, supabaseAnonKey, supabaseUrl } from '../lib/supabase';
import type { AdMediaItem, AdMediaType } from '../types/database';
import {
  broadcastLedConfig,
  persistTournamentLedConfig,
  type ActiveAdTakeover,
} from './publicDisplayService';

export const AD_MEDIA_BUCKET = 'ad-media';
export const MAX_AD_FILE_SIZE_BYTES = 150 * 1024 * 1024; // 150 MB

export const ACCEPTED_AD_FILE_INPUT =
  '.mp4,.m4v,.mov,.webm,.gif,.png,.jpg,.jpeg,.webp,.json,video/mp4,video/quicktime,video/x-m4v,video/webm,image/gif,image/png,image/jpeg,image/webp,application/json';

function requireClient() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not connected.');
  return client;
}

export function detectAdMediaType(file: File): {
  mediaType: AdMediaType;
  mimeType: string;
} {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mime = (file.type || '').toLowerCase();

  if (
    ext === 'mp4' ||
    ext === 'm4v' ||
    ext === 'mov' ||
    ext === 'webm' ||
    mime.startsWith('video/')
  ) {
    const resolvedMime =
      mime ||
      (ext === 'mov'
        ? 'video/quicktime'
        : ext === 'webm'
          ? 'video/webm'
          : ext === 'm4v'
            ? 'video/x-m4v'
            : 'video/mp4');
    return { mediaType: 'video', mimeType: resolvedMime };
  }

  if (ext === 'gif' || mime === 'image/gif') {
    return { mediaType: 'animation', mimeType: 'image/gif' };
  }

  if (ext === 'json' || mime === 'application/json' || mime === 'text/json') {
    return { mediaType: 'animation', mimeType: 'application/json' };
  }

  if (
    ext === 'png' ||
    ext === 'jpg' ||
    ext === 'jpeg' ||
    ext === 'webp' ||
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/webp'
  ) {
    const resolvedMime =
      mime ||
      (ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : 'image/jpeg');
    return { mediaType: 'image', mimeType: resolvedMime };
  }

  throw new Error(
    'Unsupported file format. Upload MP4, M4V, MOV, WebM, GIF, Lottie JSON, PNG, JPG, or WebP.'
  );
}

export function formatAdFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const AD_CACHE_TTL_MS = 20_000;
let cachedAllAds: { data: AdMediaItem[]; ts: number } | null = null;
let inFlightAllAds: Promise<AdMediaItem[]> | null = null;

export function invalidateAdMediaCache(): void {
  cachedAllAds = null;
}

export async function listAdMedia(
  tournamentId?: string | null,
  forceRefresh = false
): Promise<AdMediaItem[]> {
  if (!tournamentId) {
    if (!forceRefresh && cachedAllAds && Date.now() - cachedAllAds.ts < AD_CACHE_TTL_MS) {
      return cachedAllAds.data;
    }
    if (!forceRefresh && inFlightAllAds) {
      return inFlightAllAds;
    }
  }

  const client = requireClient();
  const req = (async () => {
    let query = client
      .from('ad_media')
      .select('*')
      .order('created_at', { ascending: false });

    if (tournamentId) {
      query = query.or(`tournament_id.eq.${tournamentId},tournament_id.is.null`);
    }

    const { data, error } = await query;
    if (error) throw error;
    const rows = (data ?? []) as AdMediaItem[];
    if (!tournamentId) {
      cachedAllAds = { data: rows, ts: Date.now() };
    }
    return rows;
  })().finally(() => {
    if (!tournamentId) {
      inFlightAllAds = null;
    }
  });

  if (!tournamentId) {
    inFlightAllAds = req;
  }
  return req;
}

export async function uploadAdMedia(params: {
  tournamentId: string;
  file: File;
  customTitle?: string;
  onProgress?: (percent: number) => void;
}): Promise<AdMediaItem> {
  const client = requireClient();
  const { file, tournamentId, onProgress } = params;

  if (file.size > MAX_AD_FILE_SIZE_BYTES) {
    throw new Error('File exceeds the 150 MB limit.');
  }

  const { mediaType, mimeType } = detectAdMediaType(file);
  const {
    data: { session },
  } = await client.auth.getSession();
  const accessToken = session?.access_token;
  if (!accessToken) {
    throw new Error('Admin login session required to upload advertisements.');
  }

  const rawBaseName = file.name.replace(/\.[^/.]+$/, '').trim() || 'Advertisement';
  const cleanTitle = (params.customTitle ?? '').trim() || rawBaseName;
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const safeSlug = rawBaseName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'ad';
  const storagePath = `${tournamentId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeSlug}.${ext}`;

  const encodedPath = storagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const uploadUrl = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/${AD_MEDIA_BUCKET}/${encodedPath}`;

  onProgress?.(2);

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', supabaseAnonKey);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('Content-Type', mimeType);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(5, Math.min(96, Math.round((evt.loaded / evt.total) * 95)));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(98);
        resolve();
      } else {
        let msg = `Storage upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
          msg = parsed.message || parsed.error || msg;
        } catch {
          // ignore non-json body
        }
        if (/bucket.*not found/i.test(msg)) {
          msg =
            'Storage bucket "ad-media" not found. Run supabase/migrations/005_ad_media_storage.sql in your Supabase SQL Editor first.';
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file to backend storage.'));
    };

    xhr.send(file);
  });

  const { data: pubData } = client.storage.from(AD_MEDIA_BUCKET).getPublicUrl(storagePath);
  const publicUrl = pubData.publicUrl;

  const { data: inserted, error: dbErr } = await client
    .from('ad_media')
    .insert({
      tournament_id: tournamentId,
      title: cleanTitle,
      media_type: mediaType,
      mime_type: mimeType,
      file_size_bytes: file.size,
      storage_path: storagePath,
      public_url: publicUrl,
      created_by: session.user.id,
    })
    .select('*')
    .single();

  if (dbErr) {
    // Clean up orphaned storage file if DB insert failed
    await client.storage.from(AD_MEDIA_BUCKET).remove([storagePath]).catch(() => {});
    throw dbErr;
  }

  onProgress?.(100);
  invalidateAdMediaCache();
  return inserted as AdMediaItem;
}

export async function renameAdMedia(adId: string, newTitle: string): Promise<AdMediaItem> {
  const client = requireClient();
  const trimmed = newTitle.trim();
  if (!trimmed) {
    throw new Error('Advertisement name cannot be empty.');
  }
  const { data, error } = await client
    .from('ad_media')
    .update({ title: trimmed })
    .eq('id', adId)
    .select('*')
    .single();
  if (error) throw error;
  invalidateAdMediaCache();
  return data as AdMediaItem;
}

export async function deleteAdMedia(item: AdMediaItem): Promise<void> {
  const client = requireClient();
  const { error: dbErr } = await client.from('ad_media').delete().eq('id', item.id);
  if (dbErr) throw dbErr;
  invalidateAdMediaCache();
  await client.storage.from(AD_MEDIA_BUCKET).remove([item.storage_path]).catch(() => {});
}

async function resolveFallbackMatchId(tournamentId: string): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data: liveRow } = await client
    .from('matches')
    .select('id')
    .eq('tournament_id', tournamentId)
    .in('status', ['live', 'innings_break'])
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if ((liveRow as { id?: string } | null)?.id) {
    return (liveRow as { id: string }).id;
  }
  const { data: anyRow } = await client
    .from('matches')
    .select('id')
    .eq('tournament_id', tournamentId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (anyRow as { id?: string } | null)?.id ?? null;
}

export async function pushAdTakeover(params: {
  tournamentId: string;
  matchId?: string | null;
  ad: AdMediaItem;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ activeAd: ActiveAdTakeover; nextRules: Record<string, unknown> | null }> {
  const client = getSupabaseClient();
  const startedAt = new Date().toISOString();
  const resolvedMatchId =
    params.matchId ?? (await resolveFallbackMatchId(params.tournamentId).catch(() => null));

  const activeAd: ActiveAdTakeover = {
    id: params.ad.id,
    title: params.ad.title,
    mediaType: params.ad.media_type,
    mimeType: params.ad.mime_type,
    publicUrl: params.ad.public_url,
    startedAt,
    triggeredByMatchId: resolvedMatchId,
  };

  const cfg = {
    activeAd,
    activeAdUpdatedAt: startedAt,
  };

  void broadcastLedConfig(params.tournamentId, cfg);
  if (resolvedMatchId) {
    void broadcastLedConfig(resolvedMatchId, cfg);
  }

  let nextRules: Record<string, unknown> | null = null;
  if (client) {
    const eventPromise = resolvedMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: resolvedMatchId,
          event_type: 'overlay_layout_change',
          title: `Ad Live: ${params.ad.title}`,
          subtitle: params.ad.media_type,
          payload: {
            adTakeover: true,
            activeAd,
            updatedAt: startedAt,
          },
        })
      : Promise.resolve({ error: null });

    const tournamentPromise = persistTournamentLedConfig(
      params.tournamentId,
      params.rulesJson,
      cfg
    ).catch(() => null);

    const [{ error: eventErr }, updatedRules] = await Promise.all([
      eventPromise,
      tournamentPromise,
    ]);
    nextRules = updatedRules;
    if (eventErr && !nextRules) {
      throw eventErr;
    }
  }

  return { activeAd, nextRules };
}

export async function cancelAdTakeover(params: {
  tournamentId: string;
  matchId?: string | null;
  rulesJson?: Record<string, unknown> | null;
}): Promise<{ nextRules: Record<string, unknown> | null }> {
  const client = getSupabaseClient();
  const updatedAt = new Date().toISOString();
  const resolvedMatchId =
    params.matchId ?? (await resolveFallbackMatchId(params.tournamentId).catch(() => null));
  const cfg = {
    activeAd: null,
    activeAdUpdatedAt: updatedAt,
  };

  void broadcastLedConfig(params.tournamentId, cfg);
  if (resolvedMatchId) {
    void broadcastLedConfig(resolvedMatchId, cfg);
  }

  let nextRules: Record<string, unknown> | null = null;
  if (client) {
    const eventPromise = resolvedMatchId
      ? client.from('match_events').insert({
          tournament_id: params.tournamentId,
          match_id: resolvedMatchId,
          event_type: 'overlay_layout_change',
          title: 'Ad Ended',
          subtitle: '',
          payload: {
            adTakeover: false,
            activeAd: null,
            updatedAt,
          },
        })
      : Promise.resolve({ error: null });

    const tournamentPromise = persistTournamentLedConfig(
      params.tournamentId,
      params.rulesJson,
      cfg
    ).catch(() => null);

    const [, updatedRules] = await Promise.all([eventPromise, tournamentPromise]);
    nextRules = updatedRules;
  }

  return { nextRules };
}
