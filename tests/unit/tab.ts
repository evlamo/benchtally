import type { Hono } from 'hono';
import { talk } from '../../backend/tab.ts';

/** One tab on a database, for the tests. It uses the same code as the page to say which shop it shows. */
export function tab(app: Hono) {
  const me = {
    shown: undefined as string | undefined,
    async request(address: string, init: RequestInit = {}): Promise<Response> {
      const path = address.replace(/^\/api/, '');
      // Every page asks for the shop before it asks for anything in it.
      if (!me.shown && !/^\/(state|shop|sample)$/.test(path)) await me.request('/state');
      const { res, shown } = await talk(app, me.shown, path, init);
      me.shown = shown;
      return res;
    },
  };
  return me;
}
