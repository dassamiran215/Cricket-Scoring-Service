import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');

  const ghRepoName = process.env.GITHUB_REPOSITORY?.split('/')[1];
  const isUserOrOrgPagesRepo = Boolean(
    ghRepoName && ghRepoName.toLowerCase().endsWith('.github.io')
  );
  const rawBase = (
    process.env.VITE_BASE_PATH ||
    env.VITE_BASE_PATH ||
    (process.env.GITHUB_ACTIONS && ghRepoName && !isUserOrOrgPagesRepo ? `/${ghRepoName}` : '')
  ).trim();
  const base = rawBase
    ? rawBase.endsWith('/')
      ? rawBase
      : `${rawBase}/`
    : '/';

  const supabaseUrl = (
    process.env.VITE_SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    env.SUPABASE_URL ||
    ''
  ).trim();

  const rawSupabaseKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  // Never forward private secret keys into the browser bundle
  const supabaseAnonKey =
    rawSupabaseKey.startsWith('sb_secret_') || rawSupabaseKey.includes('service_role')
      ? ''
      : rawSupabaseKey;

  return {
    base,
    build: {
      target: ['es2019', 'chrome75', 'safari13', 'firefox70'],
    },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'youtube-search-api-middleware',
        configureServer(server) {
          server.middlewares.use('/api/youtube/search', async (req, res) => {
            try {
              const reqUrl = new URL(req.url || '/', 'http://localhost');
              const q = (reqUrl.searchParams.get('q') || '').trim();
              if (!q) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({items: [], error: 'Query is required'}));
                return;
              }
              const ytUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D`;
              const upstream = await fetch(ytUrl, {
                headers: {
                  'User-Agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                  'Accept-Language': 'en-US,en;q=0.9',
                },
              });
              if (!upstream.ok) {
                res.statusCode = 502;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({items: [], error: `Upstream HTTP ${upstream.status}`}));
                return;
              }
              const html = await upstream.text();
              const marker = '"videoRenderer":';
              const items: Array<{
                videoId: string;
                title: string;
                channel: string;
                duration: string;
                thumbnailUrl: string;
              }> = [];
              const seen = new Set<string>();
              let idx = 0;
              while (items.length < 12) {
                const found = html.indexOf(marker, idx);
                if (found === -1) break;
                const startBrace = html.indexOf('{', found + marker.length);
                if (startBrace === -1) break;
                let depth = 0;
                let inStr = false;
                let esc = false;
                let endBrace = -1;
                for (let i = startBrace; i < html.length && i < startBrace + 40000; i += 1) {
                  const ch = html[i];
                  if (inStr) {
                    if (esc) {
                      esc = false;
                    } else if (ch === '\\') {
                      esc = true;
                    } else if (ch === '"') {
                      inStr = false;
                    }
                  } else {
                    if (ch === '"') inStr = true;
                    else if (ch === '{') depth += 1;
                    else if (ch === '}') {
                      depth -= 1;
                      if (depth === 0) {
                        endBrace = i;
                        break;
                      }
                    }
                  }
                }
                idx = found + marker.length;
                if (endBrace === -1) continue;
                try {
                  const obj = JSON.parse(html.slice(startBrace, endBrace + 1)) as {
                    videoId?: string;
                    title?: {runs?: Array<{text?: string}>; simpleText?: string};
                    longBylineText?: {runs?: Array<{text?: string}>};
                    ownerText?: {runs?: Array<{text?: string}>};
                    lengthText?: {simpleText?: string};
                    thumbnail?: {thumbnails?: Array<{url?: string}>};
                  };
                  const videoId = obj.videoId || '';
                  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
                  seen.add(videoId);
                  const title =
                    obj.title?.runs?.map((r) => r.text || '').join('') ||
                    obj.title?.simpleText ||
                    'YouTube Video';
                  const channel =
                    obj.longBylineText?.runs?.[0]?.text ||
                    obj.ownerText?.runs?.[0]?.text ||
                    'YouTube';
                  const duration = obj.lengthText?.simpleText || 'LIVE';
                  const thumbs = obj.thumbnail?.thumbnails;
                  const thumbnailUrl =
                    (thumbs && thumbs[thumbs.length - 1]?.url) ||
                    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
                  items.push({videoId, title, channel, duration, thumbnailUrl});
                } catch {
                  // skip unparseable node
                }
              }
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({items}));
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  items: [],
                  error: err instanceof Error ? err.message : 'Search failed',
                })
              );
            }
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
