// Shared helpers. The extension carries an identical copy of `norm` and `hash`
// so a passage hashes the same on both sides (used for duplicate detection).

export const norm = (t) =>
  String(t || '').toLowerCase().replace(/[\s ]+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim();

export function hash(t) {
  const s = norm(t);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + s.length.toString(36);
}

export const uid = () =>
  (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
