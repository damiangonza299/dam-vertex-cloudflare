/* =========================================================
   /api/dropi-estado — marca manual de los pedidos que van por Dropi
   POST { ids: [1,2], estado: 'cargado' | 'cancelado' | 'pendiente' }

   Tabla aparte: no toca leads.status, así marcar un pedido como cargado
   en Dropi nunca descuenta stock ni avisa a Dam Finanzas.
   La lectura va incluida en GET /api/admin-leads (dropi_estado).
   ========================================================= */

import { verifyAdminToken } from '../_lib/adminAuth.js';

const ESTADOS = ['cargado', 'cancelado', 'pendiente'];

export async function onRequestPost({ request, env }) {
  if (!(await verifyAdminToken(request, env))) return json({ ok: false, error: 'Unauthorized' }, 401);

  try {
    const body = await request.json();
    const ids  = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(Number))];
    if (!ids.length || ids.length > 1000 || !ids.every(i => Number.isInteger(i) && i > 0) || !ESTADOS.includes(body.estado)) {
      return json({ ok: false, error: 'ids y estado válido requeridos' }, 400);
    }

    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS dropi_estado (
         lead_id    INTEGER PRIMARY KEY,
         estado     TEXT NOT NULL,
         updated_at TEXT DEFAULT CURRENT_TIMESTAMP
       )`
    ).run();

    const stmt = body.estado === 'pendiente'
      ? env.DB.prepare('DELETE FROM dropi_estado WHERE lead_id = ?')
      : env.DB.prepare(
          `INSERT INTO dropi_estado (lead_id, estado) VALUES (?, '${body.estado}')
           ON CONFLICT(lead_id) DO UPDATE SET estado = excluded.estado, updated_at = CURRENT_TIMESTAMP`);
    /* batch = una transacción: o se marcan todos o ninguno */
    await env.DB.batch(ids.map(i => stmt.bind(i)));

    return json({ ok: true, count: ids.length });
  } catch (err) {
    return json({ ok: false, error: err.message }, 500);
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
