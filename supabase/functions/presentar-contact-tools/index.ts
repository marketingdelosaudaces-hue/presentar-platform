import { handlePushAction } from './push.ts';

const base = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const enc = encodeURIComponent;
const headers = {
  'Access-Control-Allow-Origin': 'https://app.presentarstudio.com',
  'Access-Control-Allow-Headers': 'authorization,apikey,content-type',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
};

class ApiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function fail(message: string, status = 400): never {
  throw new ApiError(message, status);
}

async function db(path: string, method = 'GET', body?: unknown, prefer = 'return=representation') {
  const result = await fetch(base + '/rest/v1/' + path, {
    method,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: prefer },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await result.json().catch(() => null);
  if (!result.ok) {
    if (/^PT(400|403|404|409)$/.test(value?.code)) fail(value.message, Number(value.code.slice(2)));
    fail('No se pudo consultar la información. Volvé a intentar.', 502);
  }
  return value;
}

const pushActions = ['push_status', 'push_subscribe', 'push_disable', 'push_test'];

Deno.serve(async req => {
  const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply({ error: 'Método no permitido.' }, 405);
  try {
    const bearer = req.headers.get('authorization') || '';
    if (!bearer.startsWith('Bearer ')) fail('Iniciá sesión para continuar.', 401);
    const auth = await fetch(base + '/auth/v1/user', { headers: { apikey: key, Authorization: bearer } });
    if (!auth.ok) fail('Tu sesión venció. Volvé a ingresar.', 401);
    const user = await auth.json();
    const raw = await req.text();
    if (raw.length > 15000) fail('La solicitud es demasiado grande.', 413);
    const input = JSON.parse(raw);
    if (!input || typeof input !== 'object') fail('Revisá los datos ingresados.');
    if (!pushActions.includes(input.action)) fail('Opción no disponible.');

    const [account] = await db('usuarios?id=eq.' + enc(user.id) + '&activo=eq.true&select=id&limit=1');
    if (!account) fail('Tu cuenta no está activa.', 403);
    if (typeof input.slug !== 'string' || !input.slug || input.slug.length > 150) fail('Falta la tarjeta.');
    const [card] = await db('tarjetas?slug=eq.' + enc(input.slug) + '&select=id,usuario_id,plan,activa&limit=1');
    if (!card || card.activa === false) fail('Tu tarjeta no está disponible.', 403);
    if (card.usuario_id !== user.id) {
      const [member] = await db('organizacion_miembros?usuario_id=eq.' + enc(user.id) +
        '&tarjeta_id=eq.' + enc(card.id) + '&estado=eq.activo&select=tarjeta_id&limit=1');
      if (!member) fail('No tenés acceso a esta tarjeta.', 403);
    }
    if (input.action === 'push_disable') return reply(await handlePushAction(input, user.id, card.id, db, fail));
    if (!['pro', 'business', 'corporate'].includes(String(card.plan).toLowerCase())) {
      fail('Esta función está disponible desde el plan Pro.', 403);
    }
    return reply(await handlePushAction(input, user.id, card.id, db, fail));
  } catch (error) {
    if (error instanceof ApiError) return reply({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return reply({ error: 'La solicitud es inválida.' }, 400);
    return reply({ error: 'No se pudo completar la operación.' }, 502);
  }
});
