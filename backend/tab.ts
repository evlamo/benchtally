import type { Hono } from 'hono';

/** What a tab says when it showed that there was no shop. A tab that has shown nothing yet says nothing. */
export const NONE = 'none';
/** The mark of a sample shop starts with this, so a tab knows which kind it shows without asking. */
export const SAMPLE = 'sample-';

/** These answer with the shop the tab is in afterwards. */
const DOORS = ['/shop', '/sample', '/sample/clear', '/shop/delete'];

/**
 * One request from one tab. It carries the mark of the shop that tab shows, and gives back the one it shows after the answer.
 * After a refusal that is still the old one: the page goes on showing it until the maker moves on.
 */
export async function talk(app: Hono, shown: string | undefined, path: string, init: RequestInit = {}): Promise<{ res: Response; shown: string | undefined }> {
  const headers = new Headers(init.headers);
  if (shown) headers.set('x-shop', shown);
  const res = await app.request(`/api${path}`, { ...init, headers });
  if (!res.ok) return { res, shown };
  if (path.split('?')[0] === '/state') { const s = await res.clone().json(); return { res, shown: s.none ? NONE : s.shop.mark }; }
  if (init.method === 'POST' && DOORS.includes(path)) { const s = await res.clone().json(); return { res, shown: s.shop ?? NONE }; }
  return { res, shown };
}
