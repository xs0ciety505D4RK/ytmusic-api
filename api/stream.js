import { getYtClient, resetClient, CLIENT_FALLBACK } from './_lib/ytmusic.js';

// Cache: { videoId => { url, mime_type, expireAt } }
const streamCache = new Map();

function getExpireFromUrl(url) {
  try {
    const u = new URL(url);
    const expire = u.searchParams.get('expire');
    if (expire) return parseInt(expire, 10) * 1000; // ke ms
  } catch {}
  return null;
}

function isCacheValid(entry) {
  if (!entry) return false;
  const now = Date.now();
  // Pakai expire dari URL minus 60 detik safety margin
  return now < entry.expireAt - 60_000;
}

async function validateUrl(url) {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return r.ok; // 2xx = valid
  } catch {
    return false;
  }
}

async function resolveStreamUrl(videoId) {
  // Cek cache dulu
  const cached = streamCache.get(videoId);
  if (isCacheValid(cached)) {
    // Validasi HEAD supaya catch kalau URL expired duluan
    const ok = await validateUrl(cached.url);
    if (ok) return cached;
    // Kalau gagal, hapus cache dan resolve ulang
    streamCache.delete(videoId);
  }

  const yt = await getYtClient();
  let lastError;

  for (const client of CLIENT_FALLBACK) {
    try {
      // v15+: syntax baru pakai object { client }
      const info = await yt.getBasicInfo(videoId, { client });

      if (!info.streaming_data) continue;

      const formats = info.streaming_data.adaptive_formats ?? [];
      // Pilih audio terbaik: Opus (webm) dulu, fallback AAC (mp4)
      const format =
        formats
          .filter(f => f.mime_type?.includes('audio/webm') && f.mime_type?.includes('opus'))
          .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0] ||
        formats
          .filter(f => f.mime_type?.includes('audio'))
          .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];

      if (!format) continue;

      const url = format.decipher(yt.session.player);
      if (!url) continue;

      // Validasi HEAD sebelum cache
      const ok = await validateUrl(url);
      if (!ok) {
        console.warn(`[${client}] URL gagal HEAD check, coba client berikutnya`);
        continue;
      }

      // Hitung expireAt dari URL
      const expireAt = getExpireFromUrl(url) ?? (Date.now() + 20 * 60_000);

      const entry = { url, mime_type: format.mime_type, expireAt, client };
      streamCache.set(videoId, entry);
      console.log(`[stream] OK via ${client}, expire: ${new Date(expireAt).toISOString()}`);
      return entry;

    } catch (err) {
      lastError = err;
      console.warn(`[${client}] gagal:`, err.message);

      // Kalau error 401/403 → reset singleton supaya session di-reinit
      if (err.message?.includes('401') || err.message?.includes('403')) {
        resetClient();
      }
    }
  }

  throw new Error(`Semua client gagal. Error terakhir: ${lastError?.message}`);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { id } = req.query;
  if (!id) return res.status(400).json({ success: false, error: 'ID Video wajib diisi' });

  try {
    const { url, mime_type } = await resolveStreamUrl(id);

    const rangeHeader = req.headers.range || 'bytes=0-';
    const response = await fetch(url, {
      headers: { 'Range': rangeHeader },
    });

    if (!response.ok) {
      // Stream URL expired di tengah jalan → hapus cache, suruh client retry
      streamCache.delete(id);
      return res.status(502).json({
        success: false,
        error: `Stream gagal (${response.status}). Silakan retry.`,
      });
    }

    res.status(response.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', mime_type || 'audio/webm');
    res.setHeader('Accept-Ranges', 'bytes');
    if (response.headers.get('content-range'))
      res.setHeader('Content-Range', response.headers.get('content-range'));
    if (response.headers.get('content-length'))
      res.setHeader('Content-Length', response.headers.get('content-length'));

    const reader = response.body.getReader();
    const pump = async () => {
      const { done, value } = await reader.read();
      if (done) return res.end();
      res.write(value);
      return pump();
    };
    await pump();

  } catch (error) {
    console.error('[stream] Error:', error.message);
    if (!res.headersSent)
      res.status(500).json({ success: false, error: error.message });
    else res.end();
  }
}
