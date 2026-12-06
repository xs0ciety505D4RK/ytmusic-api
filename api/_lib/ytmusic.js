import { Innertube, UniversalCache } from 'youtubei.js';

let instance = null;
let initPromise = null;

// Client fallback order berdasarkan riset terbaru 2026
// TV_EMBEDDED & MWEB paling jarang diblokir di server IP
const CLIENT_FALLBACK = ['TV_EMBEDDED', 'MWEB', 'YTMUSIC', 'ANDROID', 'WEB'];

async function createClient() {
  const yt = await Innertube.create({
    cache: new UniversalCache(false), // in-memory cache untuk player JS
    generate_session_locally: true,
  });
  return yt;
}

export async function getYtClient() {
  if (instance) return instance;
  if (initPromise) return initPromise;

  initPromise = createClient()
    .then(yt => {
      instance = yt;
      initPromise = null;
      return yt;
    })
    .catch(err => {
      initPromise = null;
      throw err;
    });

  return initPromise;
}

export function resetClient() {
  instance = null;
  initPromise = null;
}

export { CLIENT_FALLBACK };
