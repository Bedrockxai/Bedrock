/** Stands in where a page has no HTTPS, because hashing does not exist there. Such a page only gets "copy". */
export const NO_HASH = '0'.repeat(64);

export const canHash = (): boolean => typeof crypto.subtle === 'object' && crypto.subtle !== null;

/** SHA-256 as 64 hex characters. Tells whether the text in a box is still the one that was read. */
export async function sha256(text: string): Promise<string> {
  if (!canHash()) return NO_HASH;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
