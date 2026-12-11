export interface YouTubeSearchItem {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  thumbnailUrl: string;
}

export function extractYouTubeVideoId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'v')
      ) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    // not a URL
  }
  return null;
}

async function resolveVideoMetadataById(videoId: string): Promise<YouTubeSearchItem> {
  try {
    const res = await fetch(
      `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        videoId,
        title: data.title || `YouTube Video (${videoId})`,
        channel: data.author_name || 'YouTube',
        duration: 'VIDEO',
        thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
    }
  } catch {
    // fallback below
  }
  return {
    videoId,
    title: `YouTube Video (${videoId})`,
    channel: 'YouTube',
    duration: 'VIDEO',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

function formatDurationSeconds(sec: number | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return 'LIVE';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

async function searchViaLocalApi(query: string): Promise<YouTubeSearchItem[] | null> {
  try {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
    const apiUrl = `${base}/api/youtube/search?q=${encodeURIComponent(query)}`;
    const res = await fetch(apiUrl);
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = (await res.json()) as { items?: YouTubeSearchItem[] };
    if (Array.isArray(data.items) && data.items.length > 0) {
      return data.items;
    }
    return null;
  } catch {
    return null;
  }
}

async function searchViaPublicMirrors(query: string): Promise<YouTubeSearchItem[]> {
  const endpoints: Array<{
    url: string;
    parse: (json: unknown) => YouTubeSearchItem[];
  }> = [
    {
      url: `https://pipedapi.adminforge.de/search?q=${encodeURIComponent(query)}&filter=videos`,
      parse: (json) => {
        const items = (json as { items?: Array<Record<string, unknown>> })?.items ?? [];
        const out: YouTubeSearchItem[] = [];
        for (const item of items) {
          const url = typeof item.url === 'string' ? item.url : '';
          const match = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
          if (!match) continue;
          out.push({
            videoId: match[1],
            title: typeof item.title === 'string' ? item.title : 'YouTube Video',
            channel: typeof item.uploaderName === 'string' ? item.uploaderName : 'YouTube',
            duration: formatDurationSeconds(
              typeof item.duration === 'number' ? item.duration : undefined
            ),
            thumbnailUrl:
              typeof item.thumbnail === 'string' && item.thumbnail
                ? item.thumbnail
                : `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg`,
          });
        }
        return out.slice(0, 12);
      },
    },
    {
      url: `https://inv.nadeko.net/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
      parse: (json) => {
        if (!Array.isArray(json)) return [];
        const out: YouTubeSearchItem[] = [];
        for (const item of json as Array<Record<string, unknown>>) {
          const id = typeof item.videoId === 'string' ? item.videoId : '';
          if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) continue;
          out.push({
            videoId: id,
            title: typeof item.title === 'string' ? item.title : 'YouTube Video',
            channel: typeof item.author === 'string' ? item.author : 'YouTube',
            duration: formatDurationSeconds(
              typeof item.lengthSeconds === 'number' ? item.lengthSeconds : undefined
            ),
            thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          });
        }
        return out.slice(0, 12);
      },
    },
  ];

  for (const ep of endpoints) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5500);
      const res = await fetch(ep.url, { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      const parsed = ep.parse(json);
      if (parsed.length > 0) return parsed;
    } catch {
      // try next mirror
    }
  }
  return [];
}

export async function searchYouTubeVideos(rawQuery: string): Promise<YouTubeSearchItem[]> {
  const query = rawQuery.trim();
  if (!query) return [];

  const directId = extractYouTubeVideoId(query);
  if (directId) {
    const meta = await resolveVideoMetadataById(directId);
    return [meta];
  }

  const localItems = await searchViaLocalApi(query);
  if (localItems && localItems.length > 0) {
    return localItems;
  }

  const mirrorItems = await searchViaPublicMirrors(query);
  if (mirrorItems.length > 0) {
    return mirrorItems;
  }

  throw new Error(
    'Could not load YouTube search results right now. Paste any YouTube video URL or 11-character Video ID directly to play it on Universal Cast!'
  );
}
