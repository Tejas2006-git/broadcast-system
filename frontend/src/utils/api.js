/**
 * Shared backend URL, Socket.IO URL, and media/display URL helpers.
 * - Cloud production (VITE_API_URL set): routes API, Socket.IO, and relative media directly to VITE_API_URL,
 *   while Cloudinary URLs (https://...) are returned unchanged.
 * - Local / LAN Vite dev (no VITE_API_URL): routes /api, /uploads, and /socket.io through the current
 *   reachable origin (proxied by Vite on port 5173) so mobile/TV browsers never hit port 5000 firewall blocks.
 */
const envApiUrl = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL.replace(/\/+$/, '')
  : '';

export const BACKEND_URL =
  envApiUrl ||
  (typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:5000`
    : 'http://localhost:5000');

export const SOCKET_URL =
  envApiUrl ||
  (typeof window !== 'undefined' && import.meta.env.DEV
    ? window.location.origin
    : BACKEND_URL);

/**
 * Resolves either a full cloud URL (e.g., Cloudinary https://...) or a backend-relative path (/uploads/... or /api/media/announcement/...).
 */
export function getMediaUrl(filePath) {
  if (!filePath) return '';
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const normalized = filePath.startsWith('/') ? filePath : `/${filePath}`;
  if (typeof window !== 'undefined' && import.meta.env.DEV && !envApiUrl) {
    return `${window.location.origin}${normalized}`;
  }
  return `${BACKEND_URL}${normalized}`;
}

/**
 * Returns the browser URL for a given LED display player.
 */
export function getDisplayPlayerUrl(displayId, lanIp = '') {
  if (lanIp && lanIp !== 'localhost' && lanIp !== '127.0.0.1') {
    const port = typeof window !== 'undefined' && window.location.port ? `:${window.location.port}` : ':5173';
    const proto = typeof window !== 'undefined' ? window.location.protocol : 'http:';
    return `${proto}//${lanIp}${port}/display/${displayId}`;
  }
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  return `${origin}/display/${displayId}`;
}
