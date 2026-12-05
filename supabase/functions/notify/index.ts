// notify — delivers Jalan App alerts to phones (Web Push).
// POST from the database (pg_net) with header x-notify-secret: { kind, title, body, url, user? }
// GET returns the public key phones need to subscribe (makes the key pair the first time).
// Keys and the shared secret live in Supabase Vault; nothing secret is in this file.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-notify-secret, authorization, apikey',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

let keys: { public: string; private: string } | null = null;
async function getKeys() {
  if (keys) return keys;
  const { data, error } = await db.rpc('notify_keys');
  if (error) throw error;
  if (data?.public && data?.private) { keys = data; return keys; }
  const k = webpush.generateVAPIDKeys();
  const { error: e2 } = await db.rpc('notify_save_keys', { p_public: k.publicKey, p_private: k.privateKey });
  if (e2) throw e2;
  const again = await db.rpc('notify_keys'); // another instance may have saved first
  keys = again.data?.public ? again.data : { public: k.publicKey, private: k.privateKey };
  return keys!;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (req.method === 'GET') {
      const k = await getKeys();
      return json({ publicKey: k.public });
    }
    if (req.method !== 'POST') return json({ error: 'method' }, 405);

    const secret = req.headers.get('x-notify-secret') || '';
    const { data: ok } = await db.rpc('notify_check_secret', { p_secret: secret });
    if (!ok) return json({ error: 'forbidden' }, 403);

    const msg = await req.json();
    const kind = String(msg.kind || 'test');
    const k = await getKeys();
    webpush.setVapidDetails('mailto:contact@jalanmills.com', k.public, k.private);

    const { data: targets, error } = await db.rpc('push_targets', { p_kind: kind, p_user: msg.user || null });
    if (error) throw error;
    const payload = JSON.stringify({
      title: String(msg.title || 'Jalan App'), body: String(msg.body || ''), url: String(msg.url || '/'),
      tag: kind === 'test' ? 'test' : kind + '-' + Date.now(), kind,
    });

    const okIds: number[] = []; const gone: number[] = []; const failed: string[] = [];
    await Promise.all((targets || []).map(async (t: { id: number; endpoint: string; p256dh: string; auth: string }) => {
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, { TTL: 60 * 60 * 12, urgency: 'high' });
        okIds.push(t.id);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(t.id); else failed.push(String(code || (e as Error).message));
      }
    }));
    if (okIds.length || gone.length) await db.rpc('push_done', { p_ok: okIds, p_gone: gone });
    console.log(JSON.stringify({ kind, targets: (targets || []).length, sent: okIds.length, removed: gone.length, failed }));
    return json({ sent: okIds.length, removed: gone.length, failed: failed.length });
  } catch (e) {
    console.error('notify error', (e as Error).message);
    return json({ error: (e as Error).message }, 500);
  }
});
