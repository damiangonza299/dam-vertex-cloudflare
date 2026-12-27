/* =========================================================
   /api/recover-sheets — Recupera pedidos que fallaron en Sheets
   Lee la cola KV (prefijo "sfb_") y los reenvía al webhook.
   POST { secret: "..." }
   ========================================================= */

const CORS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function onRequestOptions() {
  return new Response(null, { headers: CORS });
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => ({}));
    const secret = body.secret || '';
    const expectedSecret = env.RECOVER_SHEETS_SECRET;

    if (!expectedSecret) {
      return json({ ok: false, error: 'RECOVER_SHEETS_SECRET no configurado' }, 503);
    }

    if (secret !== expectedSecret) {
      return json({ ok: false, error: 'Unauthorized' }, 401);
    }

    if (!env.COUNTER_KV) {
      return json({ ok: false, error: 'KV no configurado' }, 500);
    }

    const webhookUrl = env.DCANP_SHEETS_WEBHOOK_URL;
    if (!webhookUrl) {
      return json({ ok: false, error: 'DCANP_SHEETS_WEBHOOK_URL no configurada' }, 500);
    }

    /* Listar todos los pedidos pendientes en la cola */
    const list = await env.COUNTER_KV.list({ prefix: 'sfb_' });
    const total = list.keys.length;

    if (total === 0) {
      return json({ ok: true, message: 'No hay pedidos pendientes', total: 0, enviados: 0, fallidos: 0 });
    }

    let enviados = 0;
    let fallidos = 0;
    const errores = [];

    for (const key of list.keys) {
      const dataStr = await env.COUNTER_KV.get(key.name);
      if (!dataStr) { await env.COUNTER_KV.delete(key.name); continue; }

      try {
        const data = JSON.parse(dataStr);
        const res = await fetch(webhookUrl, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'follow',
          signal:  AbortSignal.timeout(30000),
          body:    JSON.stringify(data),
        });
        if (res.ok || res.status < 500) {
          await env.COUNTER_KV.delete(key.name);
          enviados++;
        } else {
          fallidos++;
          errores.push({ key: key.name, status: res.status });
        }
      } catch (e) {
        fallidos++;
        errores.push({ key: key.name, error: e.message });
      }
    }

    return json({ ok: true, total, enviados, fallidos, errores });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}
