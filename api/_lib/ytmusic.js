import { Innertube } from 'youtubei.js';

let cachedClient = null;
let cacheTime = null;
const CACHE_TTL = 1000 * 60 * 30; // 30 menit

export async function getYtClient() {
  try {
    const now = Date.now();
    // Reset cache setiap 30 menit supaya session tidak expired
    if (cachedClient && cacheTime && (now - cacheTime) < CACHE_TTL) {
      return cachedClient;
    }

    const yt = await Innertube.create({
      client_type: 'ANDROID',
      generate_session_locally: true,
    });

    cachedClient = yt;
    cacheTime = now;
    return yt;
  } catch (error) {
    console.error("Innertube Init Error:", error);
    throw new Error("Gagal inisialisasi YouTube Engine");
  }
}
