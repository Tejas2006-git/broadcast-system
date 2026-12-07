/**
 * Shared backend URL and media/display URL helpers.
 * Uses VITE_API_URL in deployed builds (e.g., Vercel -> Render),
 * and falls back to hostname:5000 for local development.
 */
const envApiUrl = import.meta.env.VITE_API_URL
  ? import.meta.env.VITE_API_URL.replace(/\/+$/, '')
  : '';

export const BACKEND_URL =
  envApiUrl ||
  (typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:5000`
    : 'http://localhost:5000');

/**
 * Resolves either a full cloud URL (e.g., Cloudinary https://...) or a backend-relative path (/uploads/... or /api/media/announcement/...).
 */
export function getMediaUrl(filePath) {
  if (!filePath) return '';
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const normalized = filePath.startsWith('/') ? filePath : `/${filePath}`;
  if (typeof window !== 'undefined' && import.meta.env.DEV && !envApiUrl) {
    return `${BACKEND_URL}${normalized}`;
  }
  return `${BACKEND_URL}${normalized}`;
}

/**
 * Returns the public or local browser URL for a given LED display player.
 */
export function getDisplayPlayerUrl(displayId) {
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
  return `${origin}/display/${displayId}`;
}
