/* =========================================================
   Dam Vertex — Admin Panel
   ========================================================= */

const IS_DELIVERY = new URLSearchParams(location.search).get('mode') === 'delivery';

/* ── Token persistence ──
   AUTH_TOKEN  → sesión JWT, 8h (ver /api/admin-login).
   DEVICE_KEY  → JWT de "dispositivo conocido", 30 días. No sirve para leer
   datos — solo se canjea por una sesión nueva en /api/admin-refresh, para
   no pedir contraseña de nuevo en el mismo browser cuando la sesión expira. */
const TOKEN_KEY  = IS_DELIVERY ? 'dv_delivery_token'  : 'dv_admin_token';
const TOKEN_TS   = IS_DELIVERY ? 'dv_delivery_ts'     : 'dv_admin_ts';
const DEVICE_KEY = IS_DELIVERY ? 'dv_delivery_device' : 'dv_admin_device';
const MAX_AGE_MS = 8 * 60 * 60 * 1000;

/* Valida forma de JWT (header.body.signature) — descarta cualquier valor viejo
   guardado por versiones anteriores del login (ej. la contraseña cruda). */
function isValidJWT(t) {
  return typeof t === 'string' && t.split('.').length === 3;
}

function loadToken() {
  const ts = parseInt(localStorage.getItem(TOKEN_TS) || '0');
  const t  = localStorage.getItem(TOKEN_KEY) || '';
  if (!isValidJWT(t) || Date.now() - ts > MAX_AGE_MS) {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_TS);
    return '';
  }
  return t;
}

function saveToken(t) {
  localStorage.setItem(TOKEN_KEY, t);
  localStorage.setItem(TOKEN_TS, String(Date.now()));
}

function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(TOKEN_TS);
}

function saveDeviceToken(t) {
  if (t) localStorage.setItem(DEVICE_KEY, t);
}

function forgetDevice() {
  localStorage.removeItem(DEVICE_KEY);
}

/* Canjea el JWT de dispositivo (si existe) por una sesión nueva, sin pedir
   contraseña. Devuelve true si logró renovar la sesión. */
async function tryDeviceRefresh() {
  const deviceToken = localStorage.getItem(DEVICE_KEY) || '';
  if (!isValidJWT(deviceToken)) { forgetDevice(); return false; }
  try {
    const res  = await fetch('/api/admin-refresh', {
      method:  'POST',
      headers: { 'Authorization': `Bearer ${deviceToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.token) {
      AUTH_TOKEN = data.token;
      saveToken(data.token);
      return true;
    }
  } catch (_) {}
  forgetDevice();
  return false;
}

let AUTH_TOKEN       = loadToken();
let allLeads         = [];
let _blockedPhones   = new Set();
let activeDateFilter    = 'all';
let activeDateRangeFrom = '';
let activeDateRangeTo   = '';
let _activeProducts  = [];

/* ── Bootstrap ── */
document.addEventListener('DOMContentLoaded', () => {
if (IS_DELIVERY) {
  const h1 = document.querySelector('.admin-nav h1');
  if (h1) h1.textContent = 'DAM VERTEX — Modo Delivery';

  const exportBtn = document.getElementById('export-csv-btn');
  if (exportBtn) exportBtn.style.display = 'none';

  const statsBar = document.querySelector('.admin-stats');
  if (statsBar) statsBar.style.display = 'none';

  document.querySelectorAll('[data-tab="ads"], [data-tab="dashboard"], [data-tab="meta"], [data-tab="blocked"], [data-tab="insync"], [data-tab="vh"], [data-tab="dropi"]').forEach(btn => {
    btn.style.display = 'none';
  });

  initShippingPanel();

  // 🔒 Bloquear edición en productos (solo visual)
  const observer = new MutationObserver(() => {
    const productInputs = document.querySelectorAll(
      '[data-tab-content="products"] input, [data-tab-content="products"] select, [data-tab-content="products"] textarea'
    );

    productInputs.forEach(el => {
      el.disabled = true;
    });

    const productButtons = document.querySelectorAll(
      '[data-tab-content="products"] button'
    );

    productButtons.forEach(btn => {
      const text = btn.textContent.toLowerCase();

      if (
        text.includes('guardar') ||
        text.includes('crear') ||
        text.includes('editar') ||
        text.includes('eliminar')
      ) {
        btn.style.display = 'none';
      }
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
} else {
  initShippingPanel();
}
  const dp = document.getElementById('date-picker');
  if (dp) dp.value = new Date().toLocaleDateString('sv-SE');

  if (AUTH_TOKEN) {
    showPanel();
    loadLeads();
    _scanIntelligence();
  } else {
    tryDeviceRefresh().then(ok => {
      if (ok) { showPanel(); loadLeads(); _scanIntelligence(); }
      else    { showLogin(); }
    });
  }
  // Refrescar leads cada 90 s cuando el tab está visible (sincroniza todos los dispositivos tras el scan)
  setInterval(() => { if (!document.hidden && AUTH_TOKEN) loadLeads(); }, 90000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && AUTH_TOKEN) { loadLeads(); _scanIntelligence(); } });
  /* Algunos navegadores mobile restauran la página desde bfcache al volver
     con "atrás" (ej. después de abrir wa.me) mostrando el DOM congelado tal
     como quedó — forzar un refresh de datos evita que quede en blanco/vacío. */
  window.addEventListener('pageshow', e => { if (e.persisted && AUTH_TOKEN) loadLeads(); });
});

/* ── Login ── */
function showLogin() {
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('panel-screen').style.display  = 'none';
}

function showPanel() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('panel-screen').style.display  = 'block';
  loadActiveProducts();
}

async function loadActiveProducts() {
  try {
    const res = await fetch('/api/product-stock?active_only=1', {
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    _activeProducts = data.products || [];
    populateProdFilters(_activeProducts);
    MANUAL_PRODUCTS = _activeProducts.map(p => ({ slug: p.slug, name: p.name, price: p.default_price || 0 }));
  } catch (_) {}
}

function populateProdFilters(products) {
  /* #filter-product — exact product_name match */
  const fp = document.getElementById('filter-product');
  if (fp) {
    fp.innerHTML = '<option value="">Todos los productos</option>' +
      products.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
  }
  /* #dash-prod-select — exact product_name match */
  const dp = document.getElementById('dash-prod-select');
  if (dp) {
    dp.innerHTML = '<option value="">Todos los productos</option>' +
      products.map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
  }
  /* #ads-filter-prod — slug value, abbrevProduct label (slug-based filter for new products) */
  const ap = document.getElementById('ads-filter-prod');
  if (ap) {
    ap.innerHTML = '<option value="">Productos</option>' +
      products.map(p => `<option value="${esc(p.slug)}">${esc(abbrevProduct(p.name))}</option>`).join('');
  }
  /* #meta-prod-filter — slug value, abbrevProduct label */
  const mp = document.getElementById('meta-prod-filter');
  if (mp) {
    mp.innerHTML = '<option value="">Todos</option>' +
      products.map(p => `<option value="${esc(p.slug)}">${esc(abbrevProduct(p.name))}</option>`).join('');
  }
  /* #msf-product — slug values, full name label */
  const msfSel = document.getElementById('msf-product');
  if (msfSel) {
    msfSel.innerHTML = '<option value="">Seleccionar producto...</option>' +
      products.map(p => `<option value="${esc(p.slug)}">${esc(p.name)}</option>`).join('');
  }
}

document.getElementById('login-btn')?.addEventListener('click', async () => {
  const pw  = document.getElementById('login-password').value;
  const err = document.getElementById('login-err');
  if (!pw) return;

  try {
    const res  = await fetch('/api/admin-login', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ password: pw }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok && data.token) {
      AUTH_TOKEN = data.token;
      saveToken(data.token);
      saveDeviceToken(data.deviceToken);
      showPanel();
      loadLeads();
    } else {
      err.classList.add('visible');
      err.textContent = 'Contraseña incorrecta';
    }
  } catch (_) {
    err.classList.add('visible');
    err.textContent = 'Error de conexión';
  }
});

document.getElementById('login-password')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('login-btn')?.click();
});

document.getElementById('logout-btn')?.addEventListener('click', () => {
  clearToken();
  forgetDevice();
  AUTH_TOKEN = '';
  location.reload();
});

/* ── Load leads ── */
async function loadLeads() {
  try {
    const [leadsRes, blockedRes] = await Promise.all([
      fetch('/api/admin-leads',       { headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` } }),
      fetch('/api/blocked-customers', { headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` } }),
    ]);
    if (leadsRes.status === 401) {
      if (await tryDeviceRefresh()) return loadLeads();
      clearToken(); location.reload(); return;
    }
    const data        = await leadsRes.json();
    const blockedData = await blockedRes.json().catch(() => ({}));
    _blockedPhones = new Set(
      (blockedData.blocks || [])
        .filter(b => b.active)
        .map(b => normalizePhone(b.phone))
        .filter(Boolean)
    );
    renderLeads(data.leads || []);
  } catch (_) {}
}

/* ── Render ── */
function renderLeads(leads) {
  allLeads = leads;
  updateStats(leads);
  applyFilters();
  renderVHTable();
  renderDropi();
}

/* ── Dropi — pedidos que DCANP no cubre ──
   l.destino lo calcula /api/admin-leads con la lista de ciudades del panel de DCANP
   (functions/_lib/coberturaDcamp.js): 'dcamp' | 'dropi' | 'revisar'.
   l.dropi_estado es la marca manual ('cargado' | 'cancelado'), en su propia tabla:
   no cambia el estado del lead, ni el stock, ni Dam Finanzas. */
let dropiPeriod = 'week';
let dropiView   = 'pendiente';
let dropiBusy   = false;
const dropiSel  = new Set();
const DROPI_VIEWS = { pendiente: 'Sin cargar', cargado: 'Ya cargados', cancelado: 'Cancelados' };

const dropiDayPY = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date(ms));
const dropiFecha = d => d.split('-').reverse().join('/');

function dropiEstado(l) {
  if (l.status === 'cancelled') return 'cancelado';
  if (l.dropi_estado) return l.dropi_estado;
  return l.status === 'purchased' ? 'cargado' : 'pendiente';
}

/* [desde, hasta] en fecha de Paraguay; null = sin límite */
function dropiRange() {
  const ago = n => dropiDayPY(Date.now() - n * 86400000);
  if (dropiPeriod === 'today')     return [ago(0), ago(0)];
  if (dropiPeriod === 'yesterday') return [ago(1), ago(1)];
  if (dropiPeriod === 'week')      return [ago(6), ago(0)];
  if (dropiPeriod === 'range') {
    const a = document.getElementById('dropi-from').value;
    const b = document.getElementById('dropi-to').value;
    if (a && b) return a <= b ? [a, b] : [b, a];
    return a ? [a, a] : [null, b || null];
  }
  return [null, null];
}

function getDropiRows() {
  const [from, to] = dropiRange();
  return allLeads
    .filter(l => l.destino && l.product_name !== 'V.H')
    .map(l => ({
      l,
      estado: dropiEstado(l),
      day: l.operational_date_py || (l.created_at ? dropiDayPY(new Date(l.created_at.replace(' ', 'T') + 'Z')) : ''),
    }))
    .filter(r => (!from || r.day >= from) && (!to || r.day <= to));
}

/* Lo que se ve en la vista actual */
function getDropiVisible() {
  const rows = getDropiRows().filter(r => r.estado === dropiView);
  return {
    dropi:   rows.filter(r => r.l.destino === 'dropi'),
    /* un pedido "para revisar" que se marcó a mano también queda en su apartado */
    revisar: rows.filter(r => r.l.destino === 'revisar' && (dropiView === 'pendiente' || r.l.dropi_estado)),
  };
}

function setDropiPeriod(p) {
  dropiPeriod = p;
  document.getElementById('dropi-from').value = '';
  document.getElementById('dropi-to').value = '';
  dropiRefreshFilter();
}

function setDropiRange() {
  const any = document.getElementById('dropi-from').value || document.getElementById('dropi-to').value;
  dropiPeriod = any ? 'range' : 'week';
  dropiRefreshFilter();
}

function setDropiView(v) {
  dropiView = v;
  dropiRefreshFilter();
}

/* Al cambiar lo que se ve se limpia la selección: nunca queda algo marcado fuera de la vista */
function dropiRefreshFilter() {
  dropiSel.clear();
  document.querySelectorAll('[data-dropi]').forEach(b => b.classList.toggle('date-btn--active', b.dataset.dropi === dropiPeriod));
  renderDropi();
}

function toggleDropiSel(ids, on) {
  ids.forEach(id => { if (on) dropiSel.add(id); else dropiSel.delete(id); });
  renderDropi();
}

function renderDropi() {
  const box = document.getElementById('dropi-list');
  if (!box) return;
  const rows    = getDropiRows();
  const dropi   = rows.filter(r => r.l.destino === 'dropi');
  const count   = e => dropi.filter(r => r.estado === e).length;
  const visible = getDropiVisible();
  const shown   = [...visible.dropi, ...visible.revisar];
  const shownIds = new Set(shown.map(r => r.l.id));
  [...dropiSel].forEach(id => { if (!shownIds.has(id)) dropiSel.delete(id); });

  const pend = count('pendiente');
  const tab  = document.getElementById('dropi-tab-btn');
  if (tab) tab.textContent = pend ? `Dropi (${pend})` : 'Dropi';

  const [from, to] = dropiRange();
  const cuando = !from && !to ? 'Todas las fechas'
    : from === to ? dropiFecha(from)
    : !from ? `Hasta el ${dropiFecha(to)}` : `Del ${dropiFecha(from)} al ${dropiFecha(to)}`;
  const dcamp = rows.filter(r => r.l.destino === 'dcamp').length;
  document.getElementById('dropi-summary').innerHTML =
    `<strong style="color:#fff">${cuando}: ${dropi.length} pedido${dropi.length === 1 ? '' : 's'} para Dropi</strong><br>`
    + `<strong style="color:#4ade80">${count('cargado')}</strong> cargados · <strong style="color:#f87171">${count('cancelado')}</strong> cancelados · <strong style="color:#fb923c">${pend}</strong> sin cargar`
    + `<br><span style="font-size:12px;color:var(--muted)">En las mismas fechas, ${dcamp} para DCANP</span>`;

  document.getElementById('dropi-views').innerHTML = Object.entries(DROPI_VIEWS).map(([v, label]) =>
    `<button class="date-btn${v === dropiView ? ' date-btn--active' : ''}" data-dropi-view="${v}" onclick="setDropiView('${v}')">${label} (${count(v)})</button>`).join('');

  /* Acciones sobre lo seleccionado */
  const n   = dropiSel.size;
  const off = !n || dropiBusy ? 'disabled style="opacity:.4"' : '';
  const btn = (estado, label) => `<button class="date-btn" ${off} onclick="markDropi([...dropiSel],'${estado}')">${label}</button>`;
  document.getElementById('dropi-actions').innerHTML = shown.length ? `
    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-weight:700;padding:6px 0">
      <input type="checkbox" id="dropi-all" style="width:20px;height:20px" ${visible.dropi.length && visible.dropi.every(r => dropiSel.has(r.l.id)) ? 'checked' : ''}
        onchange="toggleDropiSel(getDropiVisible().dropi.map(r => r.l.id), this.checked)">
      Seleccionar todos (${visible.dropi.length})
    </label>
    ${dropiView !== 'cargado'   ? btn('cargado',   'Marcar cargados') : ''}
    ${dropiView !== 'cancelado' ? btn('cancelado', 'Marcar cancelados')  : ''}
    ${dropiView !== 'pendiente' ? btn('pendiente', 'Volver a sin cargar') : ''}
    <button class="date-btn" id="dropi-copy" onclick="copyDropiList()" style="color:#fb923c">${n ? `Copiar ${n}` : 'Copiar lista'}</button>
    <span style="color:var(--muted)">${dropiBusy ? 'Guardando…' : n ? `${n} seleccionado${n === 1 ? '' : 's'}` : ''}</span>` : '';

  const card = ({ l, estado }) => {
    const id    = Number(l.id);
    const lock  = l.status !== 'pending' && !l.dropi_estado; /* viene del estado del lead, no de una marca */
    const one   = (e, label) => `<button class="date-btn" ${dropiBusy ? 'disabled' : ''} onclick="markDropi([${id}],'${e}')">${label}</button>`;
    return `
    <div style="border:1px solid ${dropiSel.has(id) ? '#fb923c' : 'var(--border)'};border-radius:8px;padding:12px;margin-bottom:8px;font-size:13px;line-height:1.55">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <label style="display:flex;align-items:center;gap:10px;cursor:pointer;min-width:0">
          <input type="checkbox" data-dropi-id="${id}" style="width:20px;height:20px;flex:none" ${dropiSel.has(id) ? 'checked' : ''} onchange="toggleDropiSel([${id}], this.checked)">
          <strong style="color:#fff">${esc(l.name)}</strong>
        </label>
        <span style="white-space:nowrap;font-weight:700">${fmt(l.value)}</span>
      </div>
      <div style="color:#fb923c;font-weight:600">${esc(l.location_city || l.city) || 'Sin ciudad'}</div>
      <div>${esc(l.product_name)} × ${Number(l.quantity || 1)}${fmtVariant(l.variant) ? ' · ' + esc(fmtVariant(l.variant)) : ''}</div>
      <div>${esc(l.phone)}${l.address ? ' · ' + esc(l.address) : ''}</div>
      <div style="color:var(--muted);font-size:11px">${fmtDate(l.created_at)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">
        ${estado === 'pendiente' ? one('cargado', 'Ya lo cargué') + one('cancelado', 'Cancelado')
          : lock ? `<span style="color:var(--muted);font-size:12px">${l.status === 'purchased' ? 'Recibido' : 'Cancelado'} en Leads</span>`
          : one('pendiente', 'Volver a sin cargar')}
        <button class="date-btn" onclick="openEditLeadModal(${id})">Editar</button>
      </div>
    </div>`;
  };

  const block = (title, note, list) => {
    let html = `<h3 style="font-size:15px;color:#fff;margin:18px 0 4px">${title} (${list.length})</h3>
      <p style="font-size:12px;color:var(--muted);margin:0 0 10px">${note}</p>`;
    let last = null;
    list.forEach(r => {
      if (r.day !== last) {
        last = r.day;
        const ids = list.filter(x => x.day === r.day).map(x => Number(x.l.id));
        html += `<label style="display:flex;align-items:center;gap:10px;font-size:12px;font-weight:700;margin:14px 0 6px;padding-left:13px;cursor:pointer">
          <input type="checkbox" style="width:18px;height:18px" ${ids.every(i => dropiSel.has(i)) ? 'checked' : ''} onchange="toggleDropiSel([${ids}], this.checked)">
          ${esc(dropiFecha(r.day))} · ${ids.length} pedido${ids.length === 1 ? '' : 's'}</label>`;
      }
      html += card(r);
    });
    return html + (list.length ? '' : '<p style="font-size:13px;color:var(--muted)">Ninguno en estas fechas</p>');
  };

  const titulo = { pendiente: 'Para cargar en Dropi', cargado: 'Ya cargados en Dropi', cancelado: 'Cancelados' }[dropiView];
  const nota   = { pendiente: 'DCANP no llega a estas ciudades.', cargado: 'Los que marcaste como cargados y los ya recibidos.', cancelado: 'No se van a enviar.' }[dropiView];
  box.innerHTML = block(titulo, nota, visible.dropi)
    + (dropiView === 'pendiente' || visible.revisar.length
      ? block('Revisar la ciudad', 'No se reconoce la ciudad o el cliente no la escribió, así que no se carga solo en DCANP. Si la completás y DCANP llega, sale de acá.', visible.revisar)
      : '');
}

async function markDropi(ids, estado) {
  if (!ids.length || dropiBusy) return;
  if (estado === 'cancelado' && ids.length > 1 && !confirm(`¿Marcar ${ids.length} pedidos como cancelados? Podés volver atrás después.`)) return;
  dropiBusy = true;
  renderDropi();
  try {
    const res = await fetch('/api/dropi-estado', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ ids, estado }),
    });
    if (res.status === 401) throw new Error('La sesión venció. Recargá la página.');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'No se pudo guardar');
    const set = new Set(ids);
    allLeads.forEach(l => { if (set.has(l.id)) l.dropi_estado = estado === 'pendiente' ? null : estado; });
    dropiSel.clear();
  } catch (err) {
    alert('No se guardó: ' + err.message);
  }
  dropiBusy = false;
  renderDropi();
}

async function copyDropiList() {
  const v    = getDropiVisible();
  const rows = dropiSel.size ? [...v.dropi, ...v.revisar].filter(r => dropiSel.has(r.l.id)) : v.dropi;
  const text = rows.map(({ l }, i) => [
    `${i + 1}. ${l.name || ''}`,
    `Teléfono: ${l.phone || ''}`,
    `Ciudad: ${l.location_city || l.city || ''}`,
    ...(l.address ? [`Dirección: ${l.address}`] : []),
    `Producto: ${l.product_name || ''} x ${l.quantity || 1}`,
    ...(fmtVariant(l.variant) ? [`Variante: ${fmtVariant(l.variant)}`] : []),
    `Total: ${fmt(l.value)}`,
  ].join('\n')).join('\n\n');
  let msg = 'Copiado';
  if (!rows.length) msg = 'No hay pedidos';
  else { try { await navigator.clipboard.writeText(text); } catch (_) { msg = 'No se pudo copiar'; } }
  document.getElementById('dropi-copy').textContent = msg;
  setTimeout(renderDropi, 1800);
}

function updateStats(leads) {
  const total = leads.length;
  document.getElementById('stat-total').textContent = total;
}

function applyFilters() {
  const q        = (document.getElementById('search-input')?.value || '').toLowerCase();
  const product  = document.getElementById('filter-product')?.value  || '';
  const status   = document.getElementById('filter-status')?.value   || '';
  const platform = document.getElementById('filter-platform')?.value || '';

  const todayStr = new Date().toLocaleDateString('sv-SE');
  const yestStr  = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE');

  const filtered = allLeads.filter(l => {
    /* V.H (Venta Hipnótica) se gestiona aparte, en su propia sección — nunca en Leads normal */
    if (l.product_name === 'V.H') return false;

    const matchQ = !q
      || l.name?.toLowerCase().includes(q)
      || l.phone?.includes(q)
      || l.city?.toLowerCase().includes(q);
    const matchProd = !product || l.product_name === product;
    /* Filtro de plataforma: 'dcanp' = source='dcanp'; 'dam_vertex' = sin source o source distinto */
    const matchPlatform = !platform
      || (platform === 'dcanp'      && l.source === 'dcanp')
      || (platform === 'dam_vertex' && (l.source !== 'dcanp'));
    let matchStatus;
    if (activeDateFilter === 'purchased-today') {
      /* "Comprados hoy" ya exige status='purchased' — el filtro de estado no aplica */
      matchStatus = true;
    } else if (!status) {
      matchStatus = true;
    } else if (status === 'pending') {
      matchStatus = l.status === 'pending';
    } else {
      matchStatus = l.status === status;
    }

    let matchDate = true;
    if (activeDateFilter === 'purchased-today') {
      /* Leads comprados HOY sin importar cuándo se creó el lead originalmente */
      const purchasedDate = l.purchased_at
        ? new Date(l.purchased_at + 'Z').toLocaleDateString('sv-SE')
        : '';
      matchDate = l.status === 'purchased' && purchasedDate === todayStr;
    } else if (activeDateFilter !== 'all') {
      const leadDate = l.created_at
        ? new Date(l.created_at + 'Z').toLocaleDateString('sv-SE')
        : '';
      if (!leadDate) {
        matchDate = false;
      } else if (activeDateFilter === 'today') {
        matchDate = leadDate === todayStr;
      } else if (activeDateFilter === 'yesterday') {
        matchDate = leadDate === yestStr;
      } else if (activeDateFilter === 'range') {
        if (activeDateRangeFrom) matchDate = matchDate && leadDate >= activeDateRangeFrom;
        if (activeDateRangeTo)   matchDate = matchDate && leadDate <= activeDateRangeTo;
      } else {
        matchDate = leadDate === activeDateFilter;
      }
    }

    return matchQ && matchProd && matchStatus && matchDate && matchPlatform;
  });

  renderTable(filtered);
  updateStats(filtered);
  updatePurchasedTodayUI(filtered);
}

/* Panel de resumen del día — solo con "Comprados hoy" activo. Local al
   navegador (localStorage), no toca D1 ni Dam Finanzas: es un cálculo
   rápido de referencia, no reemplaza el reporte oficial de Ganancia. */
const DELIVERY_PRECIOS = {
  'lambare': 20000,
  'asuncion': 25000, 'villa elisa': 25000, 'fdo de la mora': 25000,
  'fernando de la mora': 25000, 'nemby': 25000,
  'san lorenzo': 30000, 'san antonio': 30000, 'mariano r. alonso': 30000,
  'mariano roque alonso': 30000, 'luque': 30000,
  'capiata': 35000,
  'ypane': 40000,
  'limpio': 45000, 'aregua': 45000, 'guarambare': 45000, 'itaugua': 45000,
  'villeta': 50000,
};

function normalizeCityKey(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function ptsManualKey(leadId) {
  return `dam_delivery_manual_${leadId}_${new Date().toLocaleDateString('sv-SE')}`;
}
function ptsTypeKey(leadId) {
  return `dam_delivery_manual_type_${leadId}_${new Date().toLocaleDateString('sv-SE')}`;
}

let _ptsTotal       = 0; // facturado hoy
let _ptsAutoCost    = 0; // suma de precios automáticos (ciudades reconocidas)
let _ptsManualLeads = []; // leads con ciudad no reconocida (Interior)

function updatePurchasedTodayUI(filtered) {
  const isActive  = activeDateFilter === 'purchased-today';
  const statusSel = document.getElementById('filter-status');
  const panel     = document.getElementById('purchased-today-summary');
  const tableWrap = document.getElementById('leads-table-wrap');
  if (statusSel) statusSel.style.display = isActive ? 'none' : '';
  if (panel)     panel.style.display     = isActive ? '' : 'none';
  if (tableWrap) tableWrap.classList.toggle('hide-date-col', isActive);
  if (!isActive) return;

  _ptsTotal       = filtered.reduce((sum, l) => sum + (Number(l.value) || 0), 0);
  _ptsAutoCost    = 0;
  _ptsManualLeads = [];
  filtered.forEach(l => {
    const price = DELIVERY_PRECIOS[normalizeCityKey(l.city)];
    if (price != null) _ptsAutoCost += price;
    else _ptsManualLeads.push(l);
  });

  renderPurchasedTodaySummary();
}

function renderPurchasedTodaySummary() {
  const breakdown = document.getElementById('pts-manual-breakdown');
  if (breakdown) {
    breakdown.innerHTML = _ptsManualLeads.map(l => {
      const isEncomienda = localStorage.getItem(ptsTypeKey(l.id)) === 'encomienda';
      const placeholder  = isEncomienda ? 'Costo encomienda - Gs' : 'Interior - Gs';
      return `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;gap:6px">
        <span style="font-size:11px;color:rgba(255,255,255,.45);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:120px">${esc(l.name || '')} · ${esc(l.city || 'Sin ciudad')}</span>
        <label style="display:flex;align-items:center;gap:3px;font-size:10px;color:rgba(255,255,255,.5);white-space:nowrap;cursor:pointer">
          <input type="checkbox" data-pts-type="${l.id}" ${isEncomienda ? 'checked' : ''} style="cursor:pointer">
          Encomienda
        </label>
        <input type="number" data-pts-manual="${l.id}" min="0" step="1000" placeholder="${placeholder}" value="${localStorage.getItem(ptsManualKey(l.id)) || ''}"
          style="width:110px;background:#1a1a1a;border:1px solid rgba(255,255,255,.1);color:#fff;font-size:12px;padding:4px 8px;border-radius:6px;text-align:right;font-family:inherit">
      </div>`;
    }).join('');
  }

  const manualCost   = _ptsManualLeads.reduce((sum, l) => sum + (Number(localStorage.getItem(ptsManualKey(l.id))) || 0), 0);
  const deliveryTotal = _ptsAutoCost + manualCost;
  const charge         = _ptsTotal - deliveryTotal;

  const totalEl    = document.getElementById('pts-total');
  const deliveryEl = document.getElementById('pts-delivery-total');
  const chargeEl   = document.getElementById('pts-profit');
  if (totalEl)    totalEl.textContent    = 'Gs. ' + _ptsTotal.toLocaleString('es-PY');
  if (deliveryEl) deliveryEl.textContent = 'Gs. ' + deliveryTotal.toLocaleString('es-PY');
  if (chargeEl)   chargeEl.textContent   = 'Gs. ' + charge.toLocaleString('es-PY');
}

document.getElementById('pts-manual-breakdown')?.addEventListener('input', e => {
  const id = e.target?.dataset?.ptsManual;
  if (!id) return;
  localStorage.setItem(ptsManualKey(id), e.target.value || '0');
  renderPurchasedTodaySummary();
});

document.getElementById('pts-manual-breakdown')?.addEventListener('change', e => {
  const id = e.target?.dataset?.ptsType;
  if (!id) return;
  localStorage.setItem(ptsTypeKey(id), e.target.checked ? 'encomienda' : 'delivery');
  renderPurchasedTodaySummary();
});

const MONTH_ABBR_ES = ['ene.','feb.','mar.','abr.','may.','jun.','jul.','ago.','sep.','oct.','nov.','dic.'];

/* Botón visible que muestra "día mes." (sin año) a partir del value del
   input real, que ahora está superpuesto (opacity:0) sobre este botón — el
   click del usuario cae directo sobre el input y abre el calendario nativo
   sin depender de showPicker()/click() sintético. */
function updateDatePickerBtnLabel() {
  const dp  = document.getElementById('date-picker');
  const btn = document.getElementById('date-picker-btn');
  if (!btn) return;
  const val = dp?.value || '';
  if (!val) { btn.textContent = 'Desde'; return; }
  const [, m, d] = val.split('-').map(Number);
  btn.textContent = `${d} ${MONTH_ABBR_ES[m - 1]}`;
}

function updateDateToBtnLabel() {
  const dt  = document.getElementById('date-to');
  const btn = document.getElementById('date-to-btn');
  if (!btn) return;
  const val = dt?.value || '';
  if (!val) { btn.textContent = 'Hasta'; return; }
  const [, m, d] = val.split('-').map(Number);
  btn.textContent = `${d} ${MONTH_ABBR_ES[m - 1]}`;
}

function setDateFilter(val) {
  activeDateFilter    = val;
  activeDateRangeFrom = '';
  activeDateRangeTo   = '';
  ['date-all', 'date-today', 'date-yesterday', 'date-purchased-today'].forEach(id => {
    const key = id.slice(5); // remove 'date-' prefix
    document.getElementById(id)?.classList.toggle('date-btn--active', val === key);
  });
  document.getElementById('date-range-apply')?.classList.remove('date-btn--active');
  if (['all', 'today', 'yesterday', 'purchased-today'].includes(val)) {
    const dp = document.getElementById('date-picker');
    if (dp) dp.value = '';
    const dt = document.getElementById('date-to');
    if (dt) dt.value = '';
  }
  updateDatePickerBtnLabel();
  updateDateToBtnLabel();
  applyFilters();
}

document.getElementById('search-input')?.addEventListener('input', applyFilters);
document.getElementById('filter-product')?.addEventListener('change', applyFilters);
document.getElementById('filter-status')?.addEventListener('change', applyFilters);
document.getElementById('filter-platform')?.addEventListener('change', applyFilters);
document.getElementById('refresh-btn')?.addEventListener('click', loadLeads);
document.getElementById('export-csv-btn')?.addEventListener('click', exportCSV);
document.querySelector('.admin-table-wrap')?.addEventListener('scroll', closeMenus);
document.getElementById('date-all')?.addEventListener('click', () => setDateFilter('all'));
document.getElementById('date-today')?.addEventListener('click', () => setDateFilter('today'));
document.getElementById('date-yesterday')?.addEventListener('click', () => setDateFilter('yesterday'));
document.getElementById('date-purchased-today')?.addEventListener('click', () => setDateFilter('purchased-today'));
document.getElementById('date-picker')?.addEventListener('change', e => { setDateFilter(e.target.value || 'all'); });
document.getElementById('date-to')?.addEventListener('change', updateDateToBtnLabel);
document.getElementById('date-range-apply')?.addEventListener('click', () => {
  const from = document.getElementById('date-picker')?.value || '';
  const to   = document.getElementById('date-to')?.value   || '';
  if (!from && !to) { setDateFilter('all'); return; }
  activeDateRangeFrom = from;
  activeDateRangeTo   = to;
  activeDateFilter    = 'range';
  ['date-all','date-today','date-yesterday','date-purchased-today'].forEach(id =>
    document.getElementById(id)?.classList.remove('date-btn--active'));
  document.getElementById('date-range-apply')?.classList.add('date-btn--active');
  applyFilters();
});
document.getElementById('manual-sale-btn')?.addEventListener('click', openManualSaleModal);
document.getElementById('manual-sale-modal')?.addEventListener('click', e => { if (e.target === e.currentTarget) closeManualSaleModal(); });
document.getElementById('msf-product')?.addEventListener('change', msfOnProductChange);

function abbrevProduct(name) {
  if (!name) return '—';
  if (name.includes('Combo') && name.includes('Reloj')) return 'Combo Reloj';
  if (name.includes('Luna Mini') || name.includes('Vibrador') || name.includes('Bala')) return 'Luna Mini';
  if (name.includes('Cepillo')) return 'Cepillo';
  if (name.includes('Lentes'))   return 'Lentes';
  if (name.includes('Imperial')) return 'Rel. Imperial';
  if (name.includes('Reloj'))    return 'Reloj';
  if (name.includes('Cadena') || name.includes('Apex')) return 'Apex';
  return name.length > 10 ? name.slice(0, 10) + '...' : name;
}

function fmtVariant(v) {
  if (!v) return '';
  try {
    const arr = JSON.parse(v);
    if (Array.isArray(arr)) return arr.join(' + ');
    return String(v);
  } catch (_) {
    return String(v);
  }
}

function abbrevVariantText(str) {
  if (!str) return '';
  return str
    .replace(/Negro Total/g, 'NT')
    .replace(/Plateado/g,    'PL')
    .replace(/Dorado/g,      'DO')
    .replace(/Verde/g,       'VD')
    .replace(/Cadena Apex/g, 'CA')
    .replace(/Cadena/g,      'CA')
    .replace(/Reloj Imperial/g, 'RI');
}

function fmtVariantCell(l) {
  const vt = fmtVariant(l.variant);
  if (!vt) return '';
  const slug = l.product_slug || '';
  const name = l.product_name || '';
  const isCombo   = slug === 'combo-reloj-cadena' || name.includes('Combo Reloj');
  const isReloj   = slug === 'reloj'   || (!slug && name.includes('Reloj')   && !name.includes('Combo') && !name.includes('Imperial'));
  const isCepillo = slug === 'cepillo' || (!slug && name.includes('Cepillo'));
  if (isReloj || isCepillo) return '';
  const full   = isCombo ? vt + ' + Cadena Apex' : vt;
  const abbrev = abbrevVariantText(full);
  return '<br><span style="font-size:10px;color:rgba(255,255,255,.45)" title="' + esc(full) + '">' + esc(abbrev) + '</span>';
}

const DELIVERY_WA_NUMBER = '595982176956';

function sendToDeliveryWA(id) {
  const l = allLeads.find(x => x.id === id);
  if (!l) return;
  const text = [
    `Total: Gs. ${Number(l.value || 0).toLocaleString('es-PY')}`,
    `Producto: ${l.product_name || ''}`,
    `Nombre: ${l.name || ''}`,
    `Teléfono: ${l.phone || ''}`,
    `Método de pago: ${l.payment_method || '—'}`,
    `Ciudad: ${l.city || '—'}`,
    ...(l.horario?.trim() ? [`Horario: ${l.horario.trim()}`] : []),
    `Cantidad: ${l.quantity || 1}`,
    '',
    'Dam Vertex — Confirmación de pedido',
  ].join('\n');
  window.open(`https://wa.me/${DELIVERY_WA_NUMBER}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

function buildActions(l) {
  const canConfirm = l.status !== 'purchased';
  const confirmBtn = canConfirm
    ? `<button class="btn-confirm btn-icon" onclick="confirmPurchase(${l.id})" title="Confirmar pago">&#10003;</button>`
    : '<span class="act-done">&#10003;</span>';

  const normPhone = normalizePhone(l.phone);
  const isBlocked = normPhone && _blockedPhones.has(normPhone);
  const blockBtn  = isBlocked
    ? `<button disabled style="opacity:.4;cursor:not-allowed">Cliente bloqueado</button>`
    : `<button onclick="blockCustomer(${l.id});closeMenus()">Bloquear cliente</button>`;

  /* Eliminar / Eliminar internamente — solo admin normal, nunca en delivery */
  const deleteBtns = IS_DELIVERY ? '' : `
      <button class="danger" onclick="deleteLead(${l.id},'${l.status}');closeMenus()">Eliminar</button>
      <button class="danger" style="font-size:10px;opacity:.8" onclick="deleteLeadInternal(${l.id},'${l.status}');closeMenus()">Eliminar internamente</button>`;

  const menuId = `menu-${l.id}`;
  return `<div class="actions-cell">
    ${confirmBtn}
    <button class="btn-menu" onclick="toggleMenu(event,this,'${menuId}')">&#8942;</button>
    <div class="action-menu" id="${menuId}">
      <button onclick="openEditLeadModal(${l.id});closeMenus()">Editar lead</button>
      <button onclick="sendToDeliveryWA(${l.id});closeMenus()">Enviar a delivery</button>
      ${blockBtn}${deleteBtns}
    </div>
  </div>`;
}

function renderTable(leads) {
  const tbody = document.getElementById('leads-tbody');
  if (!tbody) return;

  if (!leads.length) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--muted)">Sin resultados</td></tr>`;
    return;
  }

  const compact = window.innerWidth <= 700;

  tbody.innerHTML = leads.map((l, i) => `
    <tr data-id="${l.id}">
      <td class="col-num">${i + 1}</td>
      <td class="col-name" title="${esc(l.name)}">${shortName(l.name)}</td>
      <td class="col-phone">${esc(l.phone)}</td>
<td class="col-city" title="${esc(l.location_city || l.city || '')}">${formatCity(l.location_city || l.city)}</td>
<td class="col-prod" title="${esc(l.product_name)}">${esc(abbrevProduct(l.product_name))} (${Number(l.quantity || 1)})${fmtVariantCell(l)}</td>
      <td class="col-val">${Number(l.value || 0).toLocaleString('es-PY')}</td>
      <td class="col-status">${statusBadge(l)}${buildSourceBadges(l)}</td>
      <td class="col-date">${fmtDateShort(l.created_at)}</td>
      <td class="col-actions">${buildActions(l)}</td>
    </tr>
  `).join('');
}

/* ── V.H (Venta Hipnótica) — misma lógica de acciones que Leads, columnas propias ── */
function renderVHTable() {
  const tbody = document.getElementById('vh-tbody');
  if (!tbody) return;

  const leads = allLeads.filter(l => l.product_name === 'V.H');

  if (!leads.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--muted)">Sin pedidos todavía</td></tr>`;
    return;
  }

  tbody.innerHTML = leads.map(l => `
    <tr data-id="${l.id}">
      <td title="${esc(l.name)}">${shortName(l.name)}</td>
      <td>${esc(l.phone)}</td>
      <td>${esc(l.product_name)}</td>
      <td>${Number(l.value || 0).toLocaleString('es-PY')}</td>
      <td>${statusBadge(l)}</td>
      <td>${fmtDateShort(l.created_at)}</td>
      <td>${buildActions(l)}</td>
    </tr>
  `).join('');
}

function statusBadge(l) {
  const inv = l.invoice_requested ? ' <span title="Factura solicitada" style="font-size:11px;opacity:.9">🧾</span>' : '';
  return '<span class="badge badge-' + l.status + '">' + labelStatus(l.status) + '</span>' + inv;
}

/* ── Overflow menu ── */
function toggleMenu(e, btn, menuId) {
  e.stopPropagation();
  const menu = document.getElementById(menuId);
  if (!menu) return;
  const wasOpen = menu.classList.contains('open');
  closeMenus();
  if (!wasOpen) {
    const rect   = btn.getBoundingClientRect();
    const MENU_H = 160;
    const top    = (rect.bottom + MENU_H + 4 > window.innerHeight)
      ? rect.top - MENU_H - 4
      : rect.bottom + 4;
    menu.style.top   = top + 'px';
    menu.style.right = (window.innerWidth - rect.right) + 'px';
    menu.classList.add('open');
  }
}

function closeMenus() {
  document.querySelectorAll('.action-menu.open').forEach(m => m.classList.remove('open'));
}

document.addEventListener('click', closeMenus);

/* ── Confirm purchase ── */
/* FLUJO DE EVENTOS META — IMPORTANTE (ver CLAUDE.md/GEMINI.md):
   Este botón YA NO dispara ningún evento a Meta CAPI — Purchase se dispara al
   crear el lead (functions/api/leads.js), no acá. Confirmar la compra es una
   operación 100% interna: D1, stock, Dam Finanzas, desbloqueo de cliente. */
async function confirmPurchase(id) {
  if (!confirm(`¿Confirmar compra para lead #${id}? Esto actualiza stock y Dam Finanzas — no envía nada a Meta.`)) return;

  const row  = document.querySelector(`tr[data-id="${id}"]`);
  const lead = allLeads.find(l => l.id === id);
  const btn  = row?.querySelector('.btn-confirm');
  const btnOriginalHTML = btn?.innerHTML;
  if (row) row.style.opacity = '.5';
  if (btn) { btn.disabled = true; btn.textContent = 'Procesando...'; }

  try {
    /* Si el lead estaba cancelado, restaurar a pending primero */
    if (lead?.status === 'cancelled') {
      const patch = await fetch('/api/admin-leads', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
        body:    JSON.stringify({ id, status: 'pending' }),
      });
      if (!patch.ok) throw new Error('restore_failed');
    }

    const res  = await fetch('/api/confirm-purchase', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ id }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      alert(`✓ Compra confirmada para ${data.name}.`);
      loadLeads();
    } else {
      alert('Error: ' + (data.error || 'desconocido'));
      if (row) row.style.opacity = '1';
      if (btn) { btn.disabled = false; btn.innerHTML = btnOriginalHTML; }
    }
  } catch (_) {
    alert('Error de red');
    if (row) row.style.opacity = '1';
    if (btn) { btn.disabled = false; btn.innerHTML = btnOriginalHTML; }
  }
}

/* ── Cancel lead ── */
async function cancelLead(id) {
  if (!confirm(`¿Cancelar lead #${id}?`)) return;

  try {
    const res  = await fetch('/api/admin-leads', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ id, status: 'cancelled' }),
    });

    if (res.ok) {
      loadLeads();
    } else {
      const data = await res.json().catch(() => ({}));
      alert('Error al cancelar: ' + (data.error || res.status));
    }
  } catch (_) {
    alert('Error de red');
  }
}

/* ── Delete lead ── */
async function deleteLead(id, status) {
  const isPurchased = status === 'purchased';
  if (isPurchased) {
    if (!confirm(`⚠️ Lead #${id} ya fue COMPRADO y tiene registro en Dam Finanzas.\n\nSi es un pedido de prueba: confirmá para eliminar y revertir en Dam Finanzas.\n\nNO uses esto para pedidos reales. ¿Continuar?`)) return;
  } else {
    if (!confirm(`¿Eliminar lead #${id}?`)) return;
    if (!confirm(`Confirmar: ¿eliminar definitivamente #${id}? Esta acción no se puede deshacer.`)) return;
  }

  try {
    const params = isPurchased ? `?id=${id}&force=true` : `?id=${id}`;
    const res    = await fetch(`/api/admin-leads${params}`, {
      method:  'DELETE',
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json().catch(() => ({}));

    if (data.requiresConfirmation) {
      if (!confirm(data.message)) return;
      const res2 = await fetch(`/api/admin-leads?id=${id}&force=true`, {
        method:  'DELETE',
        headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
      });
      if (res2.ok) { loadLeads(); } else { alert('Error al eliminar.'); }
      return;
    }
    if (res.ok) {
      loadLeads();
    } else {
      alert('Error al eliminar: ' + (data.error || res.status));
    }
  } catch (_) {
    alert('Error de red');
  }
}

/* ── Eliminar internamente (solo pruebas) ── */
async function deleteLeadInternal(id, status) {
  const isPurchased = status === 'purchased';
  const msg = `⚠️ ELIMINAR INTERNAMENTE — lead #${id}\n\nEsto eliminará el lead de D1, limpiará Intelligence, revertirá Dam Finanzas y devolverá stock si corresponde.\n\nUsar SOLO para pruebas. NO usar en pedidos reales.\n\n¿Continuar?`;
  if (!confirm(msg)) return;
  if (isPurchased && !confirm(`Lead #${id} ya fue COMPRADO. ¿Confirmar eliminación interna y reversión de stock + Dam Finanzas?`)) return;

  try {
    const res  = await fetch(`/api/admin-leads?id=${id}&mode=internal_cleanup`, {
      method:  'DELETE',
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.ok) {
      alert('Error: ' + (data.error || res.status));
      return;
    }

    const lines = [
      `Lead #${data.lead_id} eliminado internamente.`,
      `Lead D1: ${data.deleted_lead ? '✓' : '✗'}`,
      `Intelligence: ${data.deleted_lead_quality ? '✓' : '✗'}`,
      `Stock restaurado: ${data.stock_restored ? '✓' : '✗'}`,
      `Dam Finanzas revertido: ${data.dam_finanzas_reverted ? '✓' : '✗'}`,
    ];
    if (data.notes?.length) lines.push('', ...data.notes);
    alert(lines.join('\n'));
    loadLeads();
  } catch (_) {
    alert('Error de red');
  }
}

/* ── Editar lead ── */
let _editLeadId = null;

function openEditLeadModal(id) {
  const lead = allLeads.find(l => l.id === id);
  if (!lead) return;
  _editLeadId = id;

  const modal    = document.getElementById('edit-lead-modal');
  const nameEl   = document.getElementById('elm-name');
  const cityEl   = document.getElementById('elm-city');
  const valueEl  = document.getElementById('elm-value');
  const errEl    = document.getElementById('elm-error');
  const saveBtn  = document.getElementById('elm-save-btn');

  nameEl.value  = lead.name || '';
  cityEl.value  = lead.location_city || lead.city || '';
  valueEl.value = lead.value || '';
  errEl.style.display = 'none';
  errEl.textContent   = '';
  saveBtn.disabled    = false;
  saveBtn.textContent = 'Guardar';

  // Extra product section
  const extraSlugEl = document.getElementById('elm-extra-slug');
  if (extraSlugEl) {
    extraSlugEl.innerHTML = '<option value="">Sin producto adicional</option>' +
      (_activeProducts || []).map(p => `<option value="${p.slug}">${p.name}</option>`).join('');
    extraSlugEl.value = lead.extra_product_slug || '';
    elmOnExtraSlugChange(lead.extra_product_variant || '');
  }
  const extraQtyEl = document.getElementById('elm-extra-qty');
  if (extraQtyEl) extraQtyEl.value = lead.extra_product_qty || 1;

  const variantEl = document.getElementById('elm-variant');
  if (variantEl) variantEl.value = fmtVariant(lead.variant) || '';

  modal.style.display = 'flex';
  nameEl.focus();
}

function closeEditLeadModal() {
  const modal = document.getElementById('edit-lead-modal');
  if (modal) modal.style.display = 'none';
  _editLeadId = null;
}

async function elmOnExtraSlugChange(preselectVariant = '') {
  const slug        = document.getElementById('elm-extra-slug')?.value || '';
  const variantWrap = document.getElementById('elm-extra-variant-wrap');
  const variantEl   = document.getElementById('elm-extra-variant');
  if (!variantWrap || !variantEl) return;
  if (!slug) { variantWrap.style.display = 'none'; return; }
  try {
    const res  = await fetch(`/api/product-stock?slug=${encodeURIComponent(slug)}`);
    const data = await res.json();
    const vars = data.product?.variants;
    if (vars && typeof vars === 'object' && !Array.isArray(vars)) {
      variantEl.innerHTML = Object.keys(vars)
        .map(v => `<option value="${v}">${v}</option>`).join('');
      if (preselectVariant) variantEl.value = preselectVariant;
      variantWrap.style.display = 'block';
    } else {
      variantWrap.style.display = 'none';
    }
  } catch (_) {
    variantWrap.style.display = 'none';
  }
}

async function submitEditLead() {
  if (!_editLeadId) return;

  const name     = (document.getElementById('elm-name')?.value  || '').trim();
  const city     = (document.getElementById('elm-city')?.value  || '').trim();
  const valueRaw = document.getElementById('elm-value')?.value || '';
  const errEl    = document.getElementById('elm-error');
  const saveBtn  = document.getElementById('elm-save-btn');

  const extraSlug    = document.getElementById('elm-extra-slug')?.value    || '';
  const extraVariant = extraSlug
    ? (document.getElementById('elm-extra-variant')?.value || null)
    : null;
  const extraQty     = extraSlug
    ? Math.max(1, Math.floor(Number(document.getElementById('elm-extra-qty')?.value)) || 1)
    : null;

  // elm-variant muestra un string legible ("Rosado + Rosado") armado por fmtVariant()
  // a partir del array JSON guardado en leads.variant. Si se reenvía tal cual, se pierde
  // el formato de array que espera parseLeadVariants() en confirm-purchase.js, y el
  // descuento de stock por color falla en cualquier pedido multi-unidad/multi-color.
  // Se re-codifica a array JSON acá para preservar el formato original.
  const variantText = (document.getElementById('elm-variant')?.value || '').trim();
  const variant = variantText
    ? JSON.stringify(variantText.split('+').map(s => s.trim()).filter(Boolean))
    : null;

  if (!name) {
    errEl.textContent   = 'El nombre no puede estar vacío.';
    errEl.style.display = 'block';
    return;
  }

  const numValue = Math.floor(Number(valueRaw));
  if (!valueRaw || !Number.isFinite(numValue) || numValue <= 0) {
    errEl.textContent   = 'El valor debe ser un número entero positivo.';
    errEl.style.display = 'block';
    return;
  }

  errEl.style.display = 'none';
  saveBtn.disabled    = true;
  saveBtn.textContent = 'Guardando…';

  try {
    const res  = await fetch('/api/admin-leads', {
      method:  'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({
        id: _editLeadId, name, city: city || null, value: numValue,
        extra_product_slug:    extraSlug    || null,
        extra_product_variant: extraVariant || null,
        extra_product_qty:     extraQty,
        variant,
      }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok && data.ok) {
      closeEditLeadModal();
      loadLeads();
    } else {
      errEl.textContent   = data.error || 'Error al guardar.';
      errEl.style.display = 'block';
      saveBtn.disabled    = false;
      saveBtn.textContent = 'Guardar';
    }
  } catch (_) {
    errEl.textContent   = 'Error de red.';
    errEl.style.display = 'block';
    saveBtn.disabled    = false;
    saveBtn.textContent = 'Guardar';
  }
}

/* ── Intelligence Scan: corre automáticamente al iniciar y al recuperar foco ── */
async function _scanIntelligence() {
  const COOLDOWN = 5 * 60 * 1000;
  const last = parseInt(localStorage.getItem('dam_last_scan') || '0');
  if (Date.now() - last < COOLDOWN) return;
  localStorage.setItem('dam_last_scan', String(Date.now()));
  try {
    await Promise.all([
      fetch('/api/intelligence/stale-scanner', { method: 'POST', headers: { Authorization: `Bearer ${AUTH_TOKEN}` } }),
      fetch('/api/intelligence/run-bqe', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${AUTH_TOKEN}` }, body: '{}' }),
    ]);
    loadLeads();
  } catch (_) {}
}

/* alias para llamadas manuales residuales */
function runIntelligenceScan() { _scanIntelligence(); }

/* ── Export CSV ── */
function normalizePhone(raw) {
  const digits = (raw || '').replace(/\D/g, '');
  let norm;
  if      (digits.startsWith('595')) norm = digits;
  else if (digits.startsWith('0'))   norm = '595' + digits.slice(1);
  else if (digits.startsWith('9'))   norm = '595' + digits;
  else return '';
  return /^5959\d{8}$/.test(norm) ? norm : '';
}

function exportCSV() {
  const leads = allLeads;
  if (!leads.length) { alert('No hay leads para exportar'); return; }

  const header = 'phone,normalized_phone,first_name,last_name,city,product,value,status,created_at';

  const rows = leads.map(l => {
    const parts     = (l.name || '').trim().split(/\s+/);
    const firstName = parts[0] || '';
    const lastName  = parts.slice(1).join(' ') || '';
    const normPhone = normalizePhone(l.phone);
    return [
      l.phone,
      normPhone,
      firstName,
      lastName,
      l.city || '',
      l.product_name,
      l.value || 0,
      l.status,
      l.created_at,
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
  });

  const csv  = [header, ...rows].join('\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ── Formatters ── */
function fmtDateShort(s) {
  if (!s) return '—';
  const d      = new Date(s + 'Z');
  const local  = d.toLocaleDateString('sv-SE');
  const today  = new Date().toLocaleDateString('sv-SE');
  const yest   = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE');
  if (local === today) return 'Hoy';
  if (local === yest)  return 'Ayer';
  const months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  return d.getDate() + ' ' + months[d.getMonth()];
}

function fmtShipDate(s) {
  if (!s) return '—';
  const today = getParaguayDateLocal();
  const yest  = getParaguayDateLocal(new Date(Date.now() - 86400000));
  if (s === today) return 'Hoy';
  if (s === yest)  return 'Ayer';
  const parts  = s.split('-');
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  const months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  return d + ' ' + months[m - 1];
}

function fmtCompact(n) {
  const v = Number(n || 0);
  if (v >= 1000000) return (v / 1000000).toFixed(1).replace('.0', '') + 'M';
  if (v >= 1000)    return Math.round(v / 1000) + 'k';
  return String(v);
}
function fmt(n)    { return 'Gs. ' + Number(n || 0).toLocaleString('es-PY'); }
function esc(s) {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}
function shortName(s) {
  const parts = (s || '').trim().split(/\s+/);
  if (parts.length <= 2) return esc(s);
  return esc(parts[0] + ' ' + parts[parts.length - 1]);
}
function formatCity(cityRaw) {
  if (!cityRaw) return '—';

  let city = String(cityRaw)
    .replace(/[\u{1F300}-\u{1FFFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/,/g, ' ')
    .replace(/\bparaguay\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!city) return '—';

  // Strip prefijo "LIT NNN " (referencias de ruta/zona, no nombre de ciudad)
  city = city.replace(/^lit\s+\d+\s*/, '').trim();
  if (!city) return '—';

  const aliases = [
    // Ciudades largas o nombres que ensucian mucho la tabla
    { match: 'pedro juan caballero', label: 'PJC' },
    { match: 'pedro juan', label: 'PJC' },
    { match: 'ciudad del este', label: 'CDE' },
    { match: 'fernando de la mora', label: 'FDO. de la Mora' },
    { match: 'angel toledo', label: 'FDO. de la Mora' },
    { match: 'presidente franco', label: 'Pte. Franco' },
    { match: 'coronel oviedo', label: 'Cnel. Oviedo' },
    { match: 'juan león mallorquín', label: 'J. L. Mallorquín' },
    { match: 'juan leon mallorquin', label: 'J. L. Mallorquín' },
    { match: 'j. augusto saldivar', label: 'J.A. Saldívar' },
    { match: 'j. augusto saldívar', label: 'J.A. Saldívar' },
    { match: 'j augusto saldivar', label: 'J.A. Saldívar' },
    { match: 'j augusto saldívar', label: 'J.A. Saldívar' },
    { match: 'juan augusto saldivar', label: 'J.A. Saldívar' },
    { match: 'juan augusto saldívar', label: 'J.A. Saldívar' },
    { match: 'tomas romero pereira', label: 'ATRP' },
    { match: 'tomás romero pereira', label: 'ATRP' },
    { match: 'san juan bautista', label: 'San Juan Bautista' },
    { match: 'San Pedro Del Ycuamandiyu', label: 'San Pedro' },
    { match: 'san pedro de ycuamandiyu', label: 'San Pedro' },
    { match: 'santa rosa del aguaray', label: 'Sta. Rosa Aguaray' },
    { match: 'santa rosa misiones', label: 'Santa Rosa' },
    { match: 'santa rosa del misiones', label: 'Santa Rosa' },
    { match: 'mariano roque alonso', label: 'M. R. Alonso' },
    { match: 'mcal estigarribia', label: 'Mcal. Estigarribia' },
    { match: 'mariscal estigarribia', label: 'Mcal. Estigarribia' },
    { match: 'san ignacio misiones', label: 'San Ignacio' },
    { match: 'san ignacio guazu', label: 'San Ignacio' },
    { match: 'san ignacio guazú', label: 'San Ignacio' },
    { match: 'yby yau', label: 'Yby Yaú' },
    { match: 'yby yaú', label: 'Yby Yaú' },
    { match: 'bella vista norte', label: 'Bella Vista N.' },
    { match: 'bella vista sur', label: 'Bella Vista S.' },
    { match: 'melgarejo independencia', label: 'Melgarejo-Inde.' },
    { match: 'carlos jovellanos', label: 'Carlos-Jove.' },
    { match: 'carslos jovellanos', label: 'Carlos-Jove.' },

    // Correcciones comunes, no abreviaciones agresivas
    { match: 'villa elisa', label: 'Villa Elisa' },
    { match: 'villalisa', label: 'Villa Elisa' },
    { match: 'lambare', label: 'Lambaré' },
    { match: 'capiata', label: 'Capiatá' },
    { match: 'asuncion', label: 'Asunción' },
    { match: 'plaza italia', label: 'Asunción' },
    { match: 'caaguazu', label: 'Caaguazú' },
  ];

  const found = aliases.find(item => city.includes(item.match));
  if (found) return found.label;

  // Si escribió algo tipo "Villarrica zona centro", deja solo ciudad base si es largo.
  const noiseWords = ['zona', 'barrio', 'centro', 'km', 'ruta'];
  const parts = city.split(' ').filter(Boolean);
  const noiseIndex = parts.findIndex(w => noiseWords.includes(w));

  if (noiseIndex > 0) {
    city = parts.slice(0, noiseIndex).join(' ');
  }

  return city
    .split(' ')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
function fmtDate(s){ return s ? new Date(s + 'Z').toLocaleString('es-PY', { day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit' }) : '—'; }
function labelStatus(s, short = false) {
  if (short) return { pending: 'Pend.', purchased: 'Recibido' }[s] || s;
  return { pending: 'Pendiente', purchased: 'Recibido' }[s] || s;
}

/* ── Admin tab navigation ── */
function switchAdminTab(tab) {
  document.querySelectorAll('.admin-tab').forEach(t => {
    t.classList.toggle('admin-tab--active', t.dataset.tab === tab);
  });
  const leadsSection    = document.getElementById('leads-section');
  const productsSection = document.getElementById('products-section');
  const dashSection     = document.getElementById('dashboard-section');
  const adsSection      = document.getElementById('ads-section');
  const metaSection     = document.getElementById('meta-section');
  const insyncSection    = document.getElementById('insync-section');
  const blockedSection   = document.getElementById('blocked-section');
  const shippingSection  = document.getElementById('shipping-section');
  const vhSection        = document.getElementById('vh-section');
  const dropiSection     = document.getElementById('dropi-section');
  leadsSection    && (leadsSection.style.display    = tab === 'leads'     ? '' : 'none');
  productsSection && (productsSection.style.display = tab === 'products'  ? '' : 'none');
  dashSection     && (dashSection.style.display     = tab === 'dashboard' ? '' : 'none');
  adsSection      && (adsSection.style.display      = tab === 'ads'       ? '' : 'none');
  metaSection     && (metaSection.style.display     = tab === 'meta'      ? '' : 'none');
  insyncSection   && (insyncSection.style.display   = tab === 'insync'    ? '' : 'none');
  blockedSection  && (blockedSection.style.display  = tab === 'blocked'   ? '' : 'none');
  shippingSection && (shippingSection.style.display = tab === 'shipping'  ? '' : 'none');
  vhSection       && (vhSection.style.display       = tab === 'vh'        ? '' : 'none');
  dropiSection    && (dropiSection.style.display    = tab === 'dropi'     ? '' : 'none');
  if (tab === 'products')  loadProducts();
  if (tab === 'dropi')     renderDropi();
  if (tab === 'dashboard') renderDashboard();
  if (tab === 'ads')       renderAdsTable();
  if (tab === 'meta')      loadMetaReport();
  if (tab === 'insync')    loadInsyncReport();
  if (tab === 'blocked')   loadBlockedCustomers();
  if (tab === 'shipping')  loadShippingStats();
  if (tab === 'vh')        renderVHTable();
}

/* ── DAM inSync Report ── */
let insyncPeriod  = '24h';
let insyncLanding = 'all';

async function loadInsyncReport() {
  if (!AUTH_TOKEN) return;
  const tbody1   = document.getElementById('insync-cta-tbody');
  const tbody2   = document.getElementById('insync-sections-tbody');
  const lowVol   = document.getElementById('insync-low-volume');
  const insights = document.getElementById('insync-insights-list');

  const loading = '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">Cargando…</td></tr>';
  if (tbody1) tbody1.innerHTML = loading.replace('5', '4');
  if (tbody2) tbody2.innerHTML = loading;

  try {
    const res  = await fetch(`/api/insync-report?period=${insyncPeriod}&landing=${insyncLanding}`, {
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'error');


    /* Volume */
    const s = data.volume?.sessions || 0;
    setText('ikpi-sessions',    s);
    setText('ikpi-scroll50',    (data.attention?.scroll_funnel?.p50 || 0) + '%');
    setText('ikpi-scroll75',    (data.attention?.scroll_funnel?.p75 || 0) + '%');
    if (lowVol) lowVol.style.display = data.volume?.low_volume ? '' : 'none';

    /* Atención — top section */
    const topSec = (data.attention?.sections || []).filter(s => !s.low_volume && s.attention_score != null).sort((a, b) => b.attention_score - a.attention_score)[0];
    setText('ikpi-top-section', topSec ? topSec.name : '—');

    /* Conversión */
    const totalClicks = (data.conversion?.cta_funnel || []).reduce((acc, c) => acc + (c.clicks || 0), 0);
    const totalModals = (data.conversion?.cta_funnel || []).reduce((acc, c) => acc + (c.modal_opens || 0), 0);
    const topCta      = (data.conversion?.cta_funnel || [])[0];
    setText('ikpi-cta-clicks',   totalClicks);
    setText('ikpi-modal-rate',   totalClicks ? Math.round(totalModals / totalClicks * 100) + '%' : '—');
    setText('ikpi-form-submits', data.conversion?.form_submits || 0);
    setText('ikpi-top-cta',      topCta ? topCta.cta_type : '—');

    /* Revenue */
    const rev = data.revenue || {};
    setText('ikpi-attributed-leads', rev.attributed_leads || 0);
    setText('ikpi-purchased',        rev.purchased_sessions || 0);
    setText('ikpi-revenue',          rev.total_revenue_gs ? 'Gs. ' + Number(rev.total_revenue_gs).toLocaleString('es-PY') : (rev.low_volume ? '[insuf.]' : '—'));
    setText('ikpi-stock-errors',     data.errors?.stock_error || 0);

    /* CTA funnel table */
    if (tbody1) {
      const rows = data.conversion?.cta_funnel || [];
      tbody1.innerHTML = rows.length
        ? rows.map(r => `<tr>
            <td><strong>${esc(r.cta_type)}</strong></td>
            <td>${r.clicks}</td>
            <td>${r.modal_opens}</td>
            <td>${r.modal_open_rate}%</td>
          </tr>`).join('')
        : '<tr><td colspan="4" style="text-align:center;padding:20px;color:var(--muted)">Sin datos en este período</td></tr>';
    }

    /* Sections table */
    if (tbody2) {
      const rows = data.attention?.sections || [];
      tbody2.innerHTML = rows.length
        ? rows.map(r => {
            const score = r.attention_score != null
              ? `<span class="insync-score ${r.attention_score >= 60 ? 'insync-score-high' : r.attention_score >= 35 ? 'insync-score-med' : 'insync-score-low'}">${r.attention_score}</span>`
              : `<span class="insync-score insync-score-null">[insuf.]</span>`;
            return `<tr>
              <td>${esc(r.name)}</td>
              <td>${r.views}</td>
              <td>${r.avg_time_s ? r.avg_time_s + 's' : '—'}</td>
              <td>${r.reach_pct}%</td>
              <td>${score}</td>
            </tr>`;
          }).join('')
        : '<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--muted)">Sin datos de secciones</td></tr>';
    }

    /* Insights */
    if (insights) {
      const ins = data.insights || [];
      insights.innerHTML = ins.length
        ? ins.map(i => `<div class="insync-insight insync-insight-${i.type}"><strong>[${i.type}]</strong> ${esc(i.text)}</div>`).join('')
        : '<div style="color:rgba(255,255,255,.3);font-size:12px">Sin insights disponibles para este período.</div>';
    }

  } catch (err) {
    const errRow = `<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--red)">Error: ${err.message}</td></tr>`;
    if (tbody1) tbody1.innerHTML = errRow.replace('5', '4');
    if (tbody2) tbody2.innerHTML = errRow;
  }
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

document.addEventListener('DOMContentLoaded', () => {
  /* inSync period buttons */
  document.querySelectorAll('[data-iperiod]').forEach(btn => {
    btn.addEventListener('click', () => {
      insyncPeriod = btn.dataset.iperiod;
      document.querySelectorAll('[data-iperiod]').forEach(b => b.classList.toggle('insync-period-btn--active', b === btn));
      loadInsyncReport();
    });
  });

  /* inSync landing buttons */
  document.querySelectorAll('[data-ilanding]').forEach(btn => {
    btn.addEventListener('click', () => {
      insyncLanding = btn.dataset.ilanding;
      document.querySelectorAll('[data-ilanding]').forEach(b => b.classList.toggle('insync-period-btn--active', b === btn));
      loadInsyncReport();
    });
  });

  /* inSync refresh */
  document.getElementById('insync-refresh-btn')?.addEventListener('click', loadInsyncReport);
});

document.getElementById('refresh-products-btn')?.addEventListener('click', loadProducts);

/* ── Products / Stock management ── */
let allProducts = [];

async function loadProducts() {
  const grid = document.getElementById('products-grid');
  if (grid) grid.innerHTML = '<p style="color:var(--muted);padding:20px 0">Cargando...</p>';
  try {
    const res = await fetch('/api/product-stock', {
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json();
    allProducts = data.products || [];
    renderProducts();
  } catch (_) {
    if (grid) grid.innerHTML = '<p style="color:var(--red);padding:20px 0">Error al cargar productos</p>';
  }
}

function renderProducts() {
  const grid = document.getElementById('products-grid');
  if (!grid) return;

  if (!allProducts.length) {
    grid.innerHTML = '<p style="color:var(--muted);padding:20px 0">Sin productos configurados en la base de datos.<br>Ejecutá la migración: <code>wrangler d1 execute dam-vertex-leads --file=migrate.sql</code></p>';
    return;
  }

  grid.innerHTML = allProducts.map(p => {
    /* Productos DCANP GROUP: se listan para poder activar/desactivar, pero
       sin controles de stock (+/-) — el stock de estos productos no se
       gestiona ni se descuenta desde acá, ver CLAUDE.md "DCANP GROUP —
       Flujo especial". */
    const isDcanp = p.platform === 'DCANP_GROUP';
    const readOnlyStock = IS_DELIVERY || isDcanp;

    const stockBadge = p.stock_total === 0
      ? '<span class="badge badge-cancelled">Agotado</span>'
      : `<span class="badge badge-purchased">${p.stock_total} en stock</span>`;
    const dcanpBadge = isDcanp
      ? ' <span style="display:inline-block;font-size:9px;font-weight:700;letter-spacing:.03em;padding:1px 6px;border-radius:4px;background:rgba(59,130,246,.14);color:#3b82f6;vertical-align:middle;margin-left:4px">DCANP</span>'
      : '';

    const variantRows = p.variants
      ? Object.entries(p.variants).map(([color, qty]) => `
          <div class="stock-row">
            <span class="stock-color">${esc(color)}</span>
            ${readOnlyStock
              ? `<span class="stock-qty">${qty}</span>`
              : `<input type="number" class="stock-input" min="0" value="${qty > 0 ? qty : ''}" placeholder="0"
                   data-slug="${esc(p.slug)}" data-variant="${esc(color)}"
                   onchange="updateVariantStock(this)">`
            }
          </div>`).join('')
      : '';

    const activeToggle = IS_DELIVERY
      ? `<span style="font-size:12px;color:var(--muted)">${p.active ? 'Activo' : 'Inactivo'}</span>`
      : `<label class="stock-active-toggle">
           <input type="checkbox" ${p.active ? 'checked' : ''}
             onchange="toggleProductActive('${esc(p.slug)}', this.checked)">
           <span>Producto activo</span>
         </label>`;

    return `
      <div class="product-card" id="pc-${esc(p.slug)}">
        <div class="product-card__header">
          <span class="product-card__name">${esc(p.name)}${dcanpBadge}</span>
          ${stockBadge}
        </div>
        <div class="stock-row">
          <span class="stock-label">Stock total</span>
          ${readOnlyStock
            ? `<span class="stock-qty">${p.stock_total}</span>`
            : `<input type="number" class="stock-input" min="0" value="${p.stock_total > 0 ? p.stock_total : ''}" placeholder="0"
                 data-slug="${esc(p.slug)}" data-field="total"
                 onchange="updateTotalStock(this)">`
          }
        </div>
        ${p.variants ? `
          <div class="stock-variants">
            <span class="stock-section-label">Por color</span>
            ${variantRows}
          </div>` : ''}
        <div class="product-card__footer">
          ${activeToggle}
        </div>
      </div>`;
  }).join('');
}

async function updateTotalStock(input) {
  const slug  = input.dataset.slug;
  const value = Math.max(0, parseInt(input.value) || 0);
  input.value = value > 0 ? value : '';
  const prod  = allProducts.find(p => p.slug === slug);
  if (!prod) return;

  input.style.borderColor = '#fbbf24';
  try {
    const res  = await fetch('/api/product-stock', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({
        slug,
        name:          prod.name,
        stock_total:   value,
        variants_json: prod.variants ? JSON.stringify(prod.variants) : null,
        active:        prod.active,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      const i = allProducts.findIndex(p => p.slug === slug);
      if (i >= 0) allProducts[i] = data.product;
      updateProductBadge(slug, value);
      input.style.borderColor = '#4ade80';
      setTimeout(() => { input.style.borderColor = ''; }, 1200);
    } else {
      input.style.borderColor = '#f87171';
    }
  } catch (_) {
    input.style.borderColor = '#f87171';
  }
}

async function updateVariantStock(input) {
  const slug    = input.dataset.slug;
  const variant = input.dataset.variant;
  const value   = Math.max(0, parseInt(input.value) || 0);
  input.value   = value > 0 ? value : '';
  const prod    = allProducts.find(p => p.slug === slug);
  if (!prod || !prod.variants) return;

  const newVariants  = { ...prod.variants, [variant]: value };
  const newTotal     = Object.values(newVariants).reduce((s, v) => s + v, 0);

  input.style.borderColor = '#fbbf24';
  try {
    const res  = await fetch('/api/product-stock', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({
        slug,
        name:          prod.name,
        stock_total:   newTotal,
        variants_json: JSON.stringify(newVariants),
        active:        prod.active,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      const i = allProducts.findIndex(p => p.slug === slug);
      if (i >= 0) allProducts[i] = data.product;
      const totalInput = document.querySelector(`.stock-input[data-slug="${slug}"][data-field="total"]`);
      if (totalInput) { totalInput.value = newTotal > 0 ? newTotal : ''; }
      updateProductBadge(slug, newTotal);
      input.style.borderColor = '#4ade80';
      setTimeout(() => { input.style.borderColor = ''; }, 1200);
    } else {
      input.style.borderColor = '#f87171';
    }
  } catch (_) {
    input.style.borderColor = '#f87171';
  }
}

async function toggleProductActive(slug, active) {
  const prod = allProducts.find(p => p.slug === slug);
  if (!prod) return;
  try {
    const res  = await fetch('/api/product-stock', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({
        slug,
        name:          prod.name,
        stock_total:   prod.stock_total,
        variants_json: prod.variants ? JSON.stringify(prod.variants) : null,
        active:        active ? 1 : 0,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      const i = allProducts.findIndex(p => p.slug === slug);
      if (i >= 0) allProducts[i] = data.product;
    }
  } catch (_) {}
}

function updateProductBadge(slug, stockTotal) {
  const card  = document.getElementById(`pc-${slug}`);
  const badge = card?.querySelector('.product-card__header .badge');
  if (!badge) return;
  if (stockTotal === 0) { badge.className = 'badge badge-cancelled'; badge.textContent = 'Agotado'; }
  else { badge.className = 'badge badge-purchased'; badge.textContent = `${stockTotal} en stock`; }
}

/* =========================================================
   Dashboard
   ========================================================= */
let dashPeriod  = 'all';
let dashProduct = '';

function setDashPeriod(val) {
  dashPeriod = val;
  const map = { all: 'dash-date-all', today: 'dash-date-today', yesterday: 'dash-date-yesterday' };
  Object.entries(map).forEach(([p, id]) => {
    document.getElementById(id)?.classList.toggle('date-btn--active', p === val);
  });
  if (val in map) {
    const dp = document.getElementById('dash-date-picker');
    if (dp) dp.value = '';
  }
  renderDashboard();
}

document.getElementById('dash-date-all')?.addEventListener('click',       () => setDashPeriod('all'));
document.getElementById('dash-date-today')?.addEventListener('click',     () => setDashPeriod('today'));
document.getElementById('dash-date-yesterday')?.addEventListener('click', () => setDashPeriod('yesterday'));
document.getElementById('dash-date-picker')?.addEventListener('change', e => {
  const val = e.target.value;
  dashPeriod = val || 'all';
  const map = { all: 'dash-date-all', today: 'dash-date-today', yesterday: 'dash-date-yesterday' };
  Object.values(map).forEach(id => document.getElementById(id)?.classList.remove('date-btn--active'));
  if (!val) document.getElementById('dash-date-all')?.classList.add('date-btn--active');
  renderDashboard();
});

document.getElementById('dash-prod-select')?.addEventListener('change', e => {
  dashProduct = e.target.value;
  renderDashboard();
});

function getDashLeads(applyPeriod) {
  const todayStr = new Date().toLocaleDateString('sv-SE');
  const yestStr  = new Date(Date.now() - 86400000).toLocaleDateString('sv-SE');
  const now      = new Date();
  return allLeads.filter(l => {
    if (dashProduct && l.product_name !== dashProduct) return false;
    if (!applyPeriod) return true;
    const ld = l.created_at ? new Date(l.created_at + 'Z').toLocaleDateString('sv-SE') : '';
    if (dashPeriod === 'today')     return ld === todayStr;
    if (dashPeriod === 'yesterday') return ld === yestStr;
    if (dashPeriod === '7d')    return ld >= new Date(Date.now() -  7 * 86400000).toLocaleDateString('sv-SE');
    if (dashPeriod === '30d')   return ld >= new Date(Date.now() - 30 * 86400000).toLocaleDateString('sv-SE');
    if (dashPeriod === 'month') {
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      return ld.startsWith(ym);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dashPeriod)) return ld === dashPeriod;
    return true;
  });
}

function renderDashboard() {
  const leads      = getDashLeads(true);
  const chartLeads = getDashLeads(false);

  const purchased = leads.filter(l => l.status === 'purchased');
  const pending   = leads.filter(l => l.status === 'pending');
  const expired   = [];

  const revenue   = purchased.reduce((s, l) => s + (Number(l.value)    || 0), 0);
  const units     = purchased.reduce((s, l) => s + (Number(l.quantity) || 1), 0);
  const closeRate = leads.length > 0 ? (purchased.length / leads.length * 100) : 0;
  const avgTicket = purchased.length > 0 ? Math.round(revenue / purchased.length) : 0;

  const prodUnits = {};
  purchased.forEach(l => {
    const k = l.product_slug || abbrevProduct(l.product_name);
    prodUnits[k] = (prodUnits[k] || 0) + (Number(l.quantity) || 1);
  });
  const bestProdEntry = Object.entries(prodUnits).sort((a, b) => b[1] - a[1])[0];
  const bestProd = bestProdEntry
    ? [_activeProducts.find(p => p.slug === bestProdEntry[0])?.name || abbrevProduct(bestProdEntry[0]), bestProdEntry[1]]
    : null;

  const kpiEl = document.getElementById('dash-kpis');
  if (kpiEl) kpiEl.innerHTML = `
    <div class="dash-kpi"><div class="dash-kpi__val dash-kpi__val--green">Gs.&nbsp;${revenue.toLocaleString('es-PY')}</div><div class="dash-kpi__label">Facturación confirmada</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val">${leads.length}</div><div class="dash-kpi__label">Leads generados</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val dash-kpi__val--green">${purchased.length}</div><div class="dash-kpi__label">Recibidos</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val dash-kpi__val--yellow">${pending.length}</div><div class="dash-kpi__label">Pendientes</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val">${closeRate.toFixed(1)}%</div><div class="dash-kpi__label">Tasa de cierre</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val">Gs.&nbsp;${avgTicket.toLocaleString('es-PY')}</div><div class="dash-kpi__label">Ticket promedio</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val">${units}</div><div class="dash-kpi__label">Unidades vendidas</div></div>
    <div class="dash-kpi"><div class="dash-kpi__val dash-kpi__val--accent">${bestProd ? bestProd[0] : '—'}</div><div class="dash-kpi__label">Producto más vendido</div></div>
  `;

  renderDayBars(chartLeads);
  renderStatusBars(purchased.length, pending.length, expired.length);
  renderProductRanking(leads);
}

function renderDayBars(leads) {
  const el = document.getElementById('dash-bars-svg');
  if (!el) return;
  const DAYS = 30;
  const months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  const dayData = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const d       = new Date(Date.now() - i * 86400000);
    const dateStr = d.toLocaleDateString('sv-SE');
    const rev     = leads
      .filter(l => l.status === 'purchased' && l.created_at
        && new Date(l.created_at + 'Z').toLocaleDateString('sv-SE') === dateStr)
      .reduce((s, l) => s + (Number(l.value) || 0), 0);
    dayData.push({ rev, d });
  }
  const maxRev = Math.max(...dayData.map(d => d.rev), 1);
  const W = 600, H = 110;
  const slotW = (W - 20) / DAYS;
  const barW  = Math.max(2, Math.floor(slotW) - 1);
  let svg = '';
  dayData.forEach((day, i) => {
    const barH = day.rev > 0 ? Math.max(3, Math.round(day.rev / maxRev * (H - 22))) : 1;
    const x    = 10 + i * slotW;
    const y    = H - 18 - barH;
    const fill = day.rev > 0 ? '#4ade80' : 'rgba(255,255,255,.06)';
    svg += `<rect x="${x.toFixed(1)}" y="${y}" width="${barW}" height="${barH}" rx="2" fill="${fill}"/>`;
    if (i === 0 || day.d.getDate() === 1 || i === DAYS - 1) {
      svg += `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 1}" text-anchor="middle" font-size="7" fill="rgba(255,255,255,.3)">${day.d.getDate()} ${months[day.d.getMonth()]}</text>`;
    }
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;overflow:visible">${svg}</svg>`;
}

function renderStatusBars(purchased, pending, expired) {
  const el = document.getElementById('dash-status-bars');
  if (!el) return;
  const total = purchased + pending + expired;
  if (!total) {
    el.innerHTML = '<p style="font-size:13px;color:rgba(255,255,255,.3);text-align:center;padding:24px 0">Sin datos para este período</p>';
    return;
  }
  const pct = v => Math.round(v / total * 100);
  const rows = [
    ['Recibidos',  purchased, '#4ade80'],
    ['Pendientes', pending,   '#fbbf24'],
    ...(expired ? [['Vencidos', expired, '#f87171']] : []),
  ];
  el.innerHTML = rows.map(([label, val, color]) => `
    <div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
        <span style="color:${color}">${label}</span>
        <span style="color:rgba(255,255,255,.5)">${val} &middot; ${pct(val)}%</span>
      </div>
      <div style="height:6px;background:rgba(255,255,255,.06);border-radius:3px;overflow:hidden">
        <div style="height:100%;width:${pct(val)}%;background:${color};border-radius:3px"></div>
      </div>
    </div>`).join('');
}

/* =========================================================
   Ads Attribution Tab
   ========================================================= */
let adsStatusFilter  = '';
let adsAttrFilter    = 'with';
let adsProductFilter = '';

function formatProductShortName(name) {
  if (!name) return '—';
  if (name.includes('Combo') && name.includes('Reloj')) return 'Reloj + Cadena Apex';
  if (name.includes('Luna Mini') || name.includes('Vibrador') || name.includes('Bala')) return 'Luna Mini';
  if (name.includes('Cadena') || name.includes('Apex')) return 'Apex';
  if (name.includes('Cepillo'))  return 'Cepillo';
  if (name.includes('Lentes'))   return 'Lentes';
  if (name.includes('Imperial')) return 'Rel. Imperial';
  if (name.includes('Reloj'))    return 'Reloj';
  return name.length > 12 ? name.slice(0, 12) + '…' : name;
}

/*
 * Para que Anuncio y Campaña muestren nombres reales, configurar en Meta Ads:
 * URL parameters →
 *   utm_source=meta
 *   &utm_campaign={{campaign.name}}
 *   &utm_content={{ad.name}}
 *   &campaign_id={{campaign.id}}
 *   &adset_id={{adset.id}}
 *   &ad_id={{ad.id}}
 *   &campaign_name={{campaign.name}}
 *   &adset_name={{adset.name}}
 *   &ad_name={{ad.name}}
 */

function isNumericId(v) {
  return !!v && /^\d{6,}$/.test(String(v).trim());
}

function cleanAdLabel(l) {
  if (l.ad_name && !isNumericId(l.ad_name))       return l.ad_name;
  if (l.utm_content && !isNumericId(l.utm_content)) return l.utm_content;
  if (l.ad_id)                                      return l.ad_id;
  return '—';
}

function cleanCampaignLabel(l) {
  if (l.campaign_name && !isNumericId(l.campaign_name)) return l.campaign_name;
  if (l.utm_campaign  && !isNumericId(l.utm_campaign))  return l.utm_campaign;
  if (l.campaign_id)                                     return l.campaign_id;
  return '—';
}

function hasAttribution(l) {
  return !!(l.ad_name || l.ad_id || l.utm_content ||
            l.campaign_name || l.campaign_id || l.utm_campaign || l.fbclid);
}

function adsFilterChange() {
  adsStatusFilter  = document.getElementById('ads-filter-status')?.value || '';
  adsAttrFilter    = document.getElementById('ads-filter-attr')?.value ?? 'with';
  adsProductFilter = document.getElementById('ads-filter-prod')?.value  || '';
  renderAdsTable();
}

function renderAdsTable() {
  const tbody = document.getElementById('ads-tbody');
  if (!tbody) return;

  let filtered = allLeads.slice();
  if (adsStatusFilter)             filtered = filtered.filter(l => l.status === adsStatusFilter);
  if (adsAttrFilter === 'with')    filtered = filtered.filter(l =>  hasAttribution(l));
  if (adsAttrFilter === 'without') filtered = filtered.filter(l => !hasAttribution(l));
  if (adsProductFilter)            filtered = filtered.filter(l => {
    if (l.product_slug) return l.product_slug === adsProductFilter;
    const prod = _activeProducts.find(p => p.slug === adsProductFilter);
    return prod ? abbrevProduct(l.product_name) === abbrevProduct(prod.name) : false;
  });

  if (!filtered.length) {
    const msg = adsAttrFilter === 'with'
      ? 'Todavía no hay pedidos con datos de anuncio. Probá entrando desde una URL con UTMs o desde un anuncio activo.'
      : 'Sin leads para los filtros seleccionados.';
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:40px 20px;color:var(--muted);line-height:1.6;font-size:13px">${msg}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(l => {
    const adLabel       = cleanAdLabel(l);
    const campaignLabel = cleanCampaignLabel(l);
    return `<tr>
      <td>${esc(shortName(l.name))}</td>
      <td>${esc(formatProductShortName(l.product_name))}</td>
      <td><span class="ads-ellipsis" title="${esc(adLabel)}">${esc(adLabel)}</span></td>
      <td><span class="ads-ellipsis" title="${esc(campaignLabel)}">${esc(campaignLabel)}</span></td>
    </tr>`;
  }).join('');
}

/* =========================================================
   Meta Ads Report
   ========================================================= */

let metaStatusFilter  = 'active'; // 'active' | 'all'
let metaDateFilter    = '7d';     // '7d' | '30d' | 'range'
let metaProductFilter = '';
let metaCachedData    = null;
let metaCachedKey     = null;

function getMetaDates() {
  const today = new Date().toISOString().split('T')[0];
  if (metaDateFilter === 'range') {
    const since = document.getElementById('meta-since-input')?.value || '';
    const until = document.getElementById('meta-until-input')?.value || today;
    return { since, until, valid: !!since };
  }
  const days  = metaDateFilter === '7d' ? 7 : 30;
  const since = new Date(Date.now() - days * 86400000).toISOString().split('T')[0];
  return { since, until: today, valid: true };
}

document.getElementById('meta-controls')?.addEventListener('click', e => {
  const statusBtn = e.target.closest('[data-mstatus]');
  const dateBtn   = e.target.closest('[data-mdate]');

  if (statusBtn) {
    metaStatusFilter = statusBtn.dataset.mstatus;
    document.querySelectorAll('[data-mstatus]').forEach(b =>
      b.classList.toggle('meta-filter-btn--active', b.dataset.mstatus === metaStatusFilter));
    if (metaCachedData) renderMetaReport(metaCachedData);
    return;
  }

  if (dateBtn) {
    metaDateFilter = dateBtn.dataset.mdate;
    document.querySelectorAll('[data-mdate]').forEach(b =>
      b.classList.toggle('meta-filter-btn--active', b.dataset.mdate === metaDateFilter));
    const rangeRow = document.getElementById('meta-range-row');
    if (rangeRow) rangeRow.style.display = metaDateFilter === 'range' ? 'flex' : 'none';
    if (metaDateFilter !== 'range') loadMetaReport();
  }
});

document.getElementById('meta-prod-filter')?.addEventListener('change', e => {
  metaProductFilter = e.target.value;
  if (metaCachedData) renderMetaReport(metaCachedData);
});

document.getElementById('meta-range-apply')?.addEventListener('click', () => {
  const { valid } = getMetaDates();
  if (valid) loadMetaReport();
});

document.getElementById('refresh-meta-btn')?.addEventListener('click', () => {
  metaCachedData = null;
  metaCachedKey  = null;
  loadMetaReport();
});

document.getElementById('meta-alerts-toggle')?.addEventListener('click', () => {
  const alertsEl = document.getElementById('meta-alerts');
  const btn      = document.getElementById('meta-alerts-toggle');
  if (!alertsEl || !btn) return;
  const open = alertsEl.style.display !== 'none';
  alertsEl.style.display = open ? 'none' : '';
  btn.classList.toggle('meta-filter-btn--active', !open);
});

async function loadMetaReport() {
  const tbody    = document.getElementById('meta-tbody');
  const alertsEl = document.getElementById('meta-alerts');
  if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--muted)">Cargando...</td></tr>`;
  if (alertsEl) alertsEl.innerHTML = '';

  const { since, until, valid } = getMetaDates();
  if (!valid) return;
  const cacheKey = `${since}|${until}`;

  if (metaCachedData && metaCachedKey === cacheKey) {
    renderMetaReport(metaCachedData);
    return;
  }

  try {
    const res = await fetch(`/api/meta/report?since=${since}&until=${until}`, {
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    if (res.status === 401) { clearToken(); location.reload(); return; }
    const data = await res.json();
    if (data.ok) {
      metaCachedKey  = cacheKey;
      metaCachedData = data;
      renderMetaReport(data);
    } else {
      if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--red)">${esc(data.error || 'Error al cargar el reporte')}</td></tr>`;
    }
  } catch (_) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:32px;color:var(--red)">Error de red</td></tr>`;
  }
}

function renderMetaReport(data) {
  const tbody     = document.getElementById('meta-tbody');
  const alertsEl  = document.getElementById('meta-alerts');
  const noAttrEl  = document.getElementById('meta-no-attr');
  const toggleBtn = document.getElementById('meta-alerts-toggle');
  if (!tbody) return;

  let rows   = (data.rows   || []).slice();
  let alerts = (data.alerts || []).slice();

  /* ── Status filter ── */
  if (metaStatusFilter === 'active') {
    rows = rows.filter(r => {
      if (r.meta === null) return false;
      const es = r.meta.effective_status;
      if (es != null) return es === 'ACTIVE';
      return r.meta.spend_raw > 0; // fallback: no effective_status disponible
    });
  }

  /* ── Product filter ── */
  if (metaProductFilter) {
    const prod     = _activeProducts.find(p => p.slug === metaProductFilter);
    const abbrevPf = prod ? abbrevProduct(prod.name).toLowerCase() : '';
    const namePf   = metaProductFilter.toLowerCase().replace(/-/g, ' ');
    rows = rows.filter(r => {
      const pn = (r.product_name  || '').toLowerCase();
      const cn = (r.campaign_name || '').toLowerCase();
      return (r.product_slug || '') === metaProductFilter ||
             (abbrevPf && (pn.includes(abbrevPf) || cn.includes(abbrevPf))) ||
             pn.includes(namePf) || cn.includes(namePf);
    });
  }

  /* ── Sort: campañas ACTIVE primero, luego por gasto ── */
  rows.sort((a, b) => {
    const aA = a.meta?.effective_status === 'ACTIVE' ? 0 : 1;
    const bA = b.meta?.effective_status === 'ACTIVE' ? 0 : 1;
    if (aA !== bA) return aA - bA;
    return (b.meta?.spend_raw ?? 0) - (a.meta?.spend_raw ?? 0);
  });

  /* ── Alertas: filtrar por campañas visibles ── */
  const visibleNames = new Set(rows.map(r => r.campaign_name));
  if (metaStatusFilter === 'active' || metaProductFilter) {
    alerts = alerts.filter(a => Array.from(visibleNames).some(n => a.msg.startsWith(n)));
  }

  if (alertsEl) {
    const ALERT_ICONS = { ok: '✓', warn: '⚠', danger: '✕', info: 'ℹ' };
    alertsEl.innerHTML = alerts.map(a =>
      `<div class="meta-alert meta-alert-${a.level}">${ALERT_ICONS[a.level] || '·'} ${esc(a.msg)}</div>`
    ).join('');
  }
  if (toggleBtn) {
    toggleBtn.textContent = alerts.length > 0 ? `Alertas (${alerts.length})` : 'Alertas';
  }

  if (noAttrEl) {
    const noAttrLeads     = data.no_attribution_leads    ?? 0;
    const noAttrPurchased = data.unattributed_purchased  ?? 0;
    if (noAttrLeads > 0 || noAttrPurchased > 0) {
      noAttrEl.style.display = '';
      let msg = `${noAttrLeads} leads sin atribución en el período`;
      if (noAttrPurchased > 0) {
        msg += ` — de ellos, ${noAttrPurchased} están comprados pero no se pueden asignar a ninguna campaña específica.`;
      } else {
        msg += '.';
      }
      noAttrEl.textContent = msg;
    } else {
      noAttrEl.style.display = 'none';
    }
  }

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:32px;color:var(--muted)">Sin campañas para los filtros seleccionados.</td></tr>`;
    return;
  }

  const QUALITY_CLASS = {
    COMPRADOR:      'COMPRADOR',
    CURIOSOS:       'CURIOSOS',
    QUEMANDO:       'QUEMANDO',
    META_OVERATRIB: 'OVERATRIB',
    SIN_ATRIB:      'NEUTRAL',
    NEUTRAL:        'NEUTRAL',
  };
  const QUALITY_LABEL = {
    COMPRADOR:      'COMPRADOR',
    CURIOSOS:       'CURIOSOS',
    QUEMANDO:       'QUEMANDO',
    META_OVERATRIB: 'SOBRE-ATRIB',
    SIN_ATRIB:      'SIN ATRIB',
    NEUTRAL:        'NEUTRAL',
  };

  tbody.innerHTML = rows.map(row => {
    const m = row.meta;
    const d = row.d1;

    const spend = m
      ? `<span style="white-space:nowrap">Gs.&nbsp;${Number(m.spend_raw).toLocaleString('es-PY')}</span>`
      : '—';

    const roasM = (m?.roas_meta !== null && m?.roas_meta !== undefined)
      ? `${m.roas_meta}×` : '—';

    const roasR = (row.roas_real !== null && row.roas_real !== undefined)
      ? `<strong>${row.roas_real}×</strong>` : '—';

    /* ROAS prod.: solo válido cuando el producto tiene UNA sola campaña activa.
       Si el producto es compartido entre campañas, roas_real_product = null (anulado en backend). */
    const roasProd = (row.roas_real_product !== null && row.roas_real_product !== undefined)
      ? `<span style="color:rgba(255,255,255,.45)" title="ROAS sobre total del producto — válido porque es la única campaña">${row.roas_real_product}×</span>`
      : (row.product?.shared
          ? `<span style="color:rgba(255,255,255,.2)" title="Producto compartido entre campañas — ROAS no atribuible a esta campaña">—</span>`
          : '—');

    /* Meta purchase count: lo que Ads Manager atribuye (puede diferir de Real atrib.) */
    const metaPurchases = m ? (m.purchase_count ?? 0) : '—';

    /* Real prod.: total compras del producto — mismo número en todas las campañas del mismo producto */
    const realProdTitle = row.product?.shared
      ? 'Total del producto — compartido entre varias campañas, no atribuible a esta sola'
      : 'Total compras reales del producto en el rango';
    const realProd = `<span title="${realProdTitle}">${row.product?.purchased ?? 0}</span>`;

    const qClass = QUALITY_CLASS[row.quality] || 'NEUTRAL';
    const qLabel = QUALITY_LABEL[row.quality] || row.quality;

    const name = row.campaign_name;
    const campCell = name.length > 22
      ? `<span title="${esc(name)}">${esc(name.slice(0, 22))}…</span>`
      : esc(name);

    const ctrStr = m?.ctr
      ? `<span style="display:block;font-size:10px;color:rgba(255,255,255,.35);margin-top:2px">${m.ctr}% CTR</span>`
      : '';

    return `<tr>
      <td style="max-width:180px">${campCell}${ctrStr}</td>
      <td>${spend}</td>
      <td style="text-align:center">${d.total_leads}</td>
      <td style="text-align:center;color:#60a5fa">${metaPurchases}</td>
      <td style="text-align:center;color:#4ade80;font-weight:600">${d.purchased}</td>
      <td style="text-align:center;color:#a78bfa">${realProd}</td>
      <td style="text-align:center">${roasM}</td>
      <td style="text-align:center">${roasR}</td>
      <td style="text-align:center">${roasProd}</td>
      <td><span class="meta-q meta-q-${qClass}">${qLabel}</span></td>
    </tr>`;
  }).join('');
}

/* ── Source/CAPI badge helpers ── */
function labelSource(s) {
  return { manual_whatsapp: 'Manual WA', meta_ads_manual: 'Manual Ads', referido: 'Referido', otro: 'Otro' }[s] || s;
}

function capiStatusStyle(s) {
  if (s === 'sent')  return 'background:rgba(74,222,128,.12);color:#4ade80';
  if (s === 'error') return 'background:rgba(248,113,113,.12);color:#f87171';
  return 'background:rgba(255,255,255,.06);color:rgba(255,255,255,.4)';
}

function buildSourceBadges(l) {
  if (!l.source_type) return '';
  return `<br><span style="display:inline-block;margin-top:3px;font-size:10px;padding:2px 7px;border-radius:3px;background:rgba(74,222,128,.12);color:#4ade80;font-weight:700">${labelSource(l.source_type)}</span>`;
}

function buildStockBadge(l) {
  if (!l.source_type) return '';
  if (l.stock_error)
    return `<br><span style="display:inline-block;margin-top:2px;font-size:9px;padding:1px 6px;border-radius:3px;background:rgba(248,113,113,.12);color:#f87171">STOCK ERR</span>`;
  if (l.stock_deducted)
    return `<br><span style="display:inline-block;margin-top:2px;font-size:9px;padding:1px 6px;border-radius:3px;background:rgba(74,222,128,.08);color:rgba(74,222,128,.7)">Stock ↓</span>`;
  return `<br><span style="display:inline-block;margin-top:2px;font-size:9px;padding:1px 6px;border-radius:3px;background:rgba(255,255,255,.04);color:rgba(255,255,255,.3)">Sin deducir</span>`;
}

/* =========================================================
   Venta Manual WhatsApp — Modal
   ========================================================= */

let MANUAL_PRODUCTS = [
  { slug: 'cepillo',              name: 'Cepillo Eléctrico Recargable (4 Cabezales)' },
  { slug: 'lentes',               name: 'Lentes Anti Luz Azul Rojos' },
  { slug: 'reloj',                name: 'Reloj Blackout Minimal' },
  { slug: 'reloj-imperial-verde', name: 'Reloj Imperial Verde' },
  { slug: 'cadena',               name: 'Cadena Apex' },
  { slug: 'combo-reloj-cadena',   name: 'Combo Reloj Blackout Minimal + Cadena Apex' },
]; /* Sobrescrito dinámicamente por loadActiveProducts() tras login */

let msfVariantNames = [];

function openManualSaleModal() {
  const modal = document.getElementById('manual-sale-modal');
  if (!modal) return;
  document.getElementById('msf-form')?.reset();
  msfVariantNames = [];
  const rowsEl = document.getElementById('msf-variant-rows');
  if (rowsEl) rowsEl.innerHTML = '';
  const varSection = document.getElementById('msf-variant-section');
  if (varSection) varSection.style.display = 'none';
  const qtySection = document.getElementById('msf-qty-section');
  if (qtySection) qtySection.style.display = 'block';
  const attrBody = document.getElementById('msf-attr-body');
  if (attrBody) attrBody.style.display = 'none';
  const errEl = document.getElementById('msf-error');
  if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
  const extraLines = document.getElementById('msf-extra-lines');
  if (extraLines) extraLines.innerHTML = '';
  msfRecalcTotal();
  modal.style.display = 'flex';
}

/* ── Líneas de productos adicionales (venta manual con más de un producto) ──
   Cada línea es simple (producto + cantidad + precio unitario, sin variantes)
   a diferencia de la línea principal de arriba, que sí soporta variantes.
   Al guardar, cada línea crea su propio lead vía /api/manual-whatsapp-sale
   (ver submitManualSale) — reutiliza 100% la lógica de stock/CAPI/Dam
   Finanzas existente, sin tocar el backend. */
function msfAddExtraLine() {
  const container = document.getElementById('msf-extra-lines');
  if (!container) return;
  const row = document.createElement('div');
  row.className = 'msf-extra-row';
  row.style.cssText = 'display:flex;gap:6px;margin-bottom:6px;align-items:center';
  row.innerHTML = `
    <select class="msf-input msf-extra-product" style="flex:2;height:36px;padding:6px 10px" onchange="msfExtraLineChanged(this)">
      <option value="">Producto...</option>
      ${MANUAL_PRODUCTS.map(p => `<option value="${esc(p.slug)}" data-name="${esc(p.name)}" data-price="${p.price || 0}">${esc(p.name)}</option>`).join('')}
    </select>
    <input type="number" class="msf-input msf-extra-qty" min="1" value="1" style="width:52px;height:36px;padding:6px 4px;text-align:center" oninput="msfRecalcTotal()">
    <input type="number" class="msf-input msf-extra-price" min="0" step="1000" placeholder="Precio unit." style="width:100px;height:36px;padding:6px 8px" oninput="msfRecalcTotal()">
    <button type="button" onclick="this.closest('.msf-extra-row').remove();msfRecalcTotal()" style="background:none;border:1px solid rgba(248,113,113,.3);color:#f87171;border-radius:6px;cursor:pointer;font-size:18px;line-height:1;padding:0;height:36px;width:32px;font-family:inherit;flex-shrink:0" title="Quitar">&times;</button>
  `;
  container.appendChild(row);
}

function msfExtraLineChanged(sel) {
  const opt   = sel.selectedOptions[0];
  const row   = sel.closest('.msf-extra-row');
  const priceInput = row?.querySelector('.msf-extra-price');
  if (priceInput && !priceInput.value && opt?.dataset.price) priceInput.value = opt.dataset.price;
  msfRecalcTotal();
}

function msfGetExtraLines() {
  return [...document.querySelectorAll('#msf-extra-lines .msf-extra-row')].map(row => {
    const sel   = row.querySelector('.msf-extra-product');
    const opt   = sel?.selectedOptions[0];
    const qty   = Math.max(1, parseInt(row.querySelector('.msf-extra-qty')?.value) || 1);
    const price = Number(row.querySelector('.msf-extra-price')?.value) || 0;
    return { slug: sel?.value || '', name: opt?.dataset.name || '', qty, price, lineTotal: qty * price };
  }).filter(l => l.slug);
}

function msfRecalcTotal() {
  const base    = Number(document.getElementById('msf-value')?.value) || 0;
  const extra   = msfGetExtraLines().reduce((sum, l) => sum + l.lineTotal, 0);
  const totalEl = document.getElementById('msf-total-val');
  if (totalEl) totalEl.textContent = 'Gs. ' + (base + extra).toLocaleString('es-PY');
}

function closeManualSaleModal() {
  const modal = document.getElementById('manual-sale-modal');
  if (modal) modal.style.display = 'none';
}

function toggleMsfAttr() {
  const body = document.getElementById('msf-attr-body');
  if (!body) return;
  body.style.display = body.style.display === 'none' ? 'grid' : 'none';
}

function showMsfError(msg) {
  const errEl = document.getElementById('msf-error');
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.style.display = 'block';
}

async function msfOnProductChange() {
  const slug       = document.getElementById('msf-product')?.value || '';
  const varSection = document.getElementById('msf-variant-section');
  const qtySection = document.getElementById('msf-qty-section');
  const rowsEl     = document.getElementById('msf-variant-rows');
  const addBtn     = document.getElementById('msf-add-variant-row');
  if (!varSection || !qtySection || !rowsEl) return;

  rowsEl.innerHTML = '';
  msfVariantNames  = [];

  if (!slug) {
    varSection.style.display = 'none';
    qtySection.style.display = 'block';
    return;
  }

  const fetchSlug = slug === 'combo-reloj-cadena' ? 'reloj' : slug;
  try {
    const res  = await fetch(`/api/product-stock?slug=${encodeURIComponent(fetchSlug)}`);
    const data = await res.json();
    const vars = data.product?.variants;
    if (vars && typeof vars === 'object' && !Array.isArray(vars)) {
      msfVariantNames = Object.keys(vars);
    }
  } catch (_) {}

  const isCombo = slug === 'combo-reloj-cadena';

  if (msfVariantNames.length) {
    varSection.style.display = 'block';
    qtySection.style.display = 'none';
    rowsEl.innerHTML = msfBuildVariantRowHTML(msfVariantNames, isCombo);
    if (addBtn) addBtn.style.display = isCombo ? 'none' : 'block';
  } else {
    varSection.style.display = 'none';
    qtySection.style.display = 'block';
    if (addBtn) addBtn.style.display = 'block';
  }
}

function msfBuildVariantRowHTML(names, isCombo) {
  const opts = names.map(n => `<option value="${n}">${n}</option>`).join('');
  const removeBtn = isCombo ? '' :
    `<button type="button" onclick="msfRemoveVariantRow(this)" title="Quitar" ` +
    `style="background:none;border:1px solid rgba(248,113,113,.3);color:#f87171;` +
    `border-radius:6px;cursor:pointer;font-size:18px;line-height:1;padding:0;` +
    `height:36px;width:32px;font-family:inherit;flex-shrink:0">×</button>`;
  return `<div class="msf-variant-row" style="display:flex;gap:6px;margin-bottom:6px;align-items:center">` +
    `<select class="msf-input msf-variant-select" style="flex:1;height:36px;padding:6px 10px">` +
    `<option value="">Seleccioná color…</option>${opts}</select>` +
    `<input type="number" class="msf-variant-qty msf-input" min="1" value="1" ` +
    `style="width:64px;text-align:center;flex-shrink:0"${isCombo ? ' readonly' : ''}>${removeBtn}</div>`;
}

function msfAddVariantRow() {
  const rowsEl = document.getElementById('msf-variant-rows');
  if (!rowsEl || !msfVariantNames.length) return;
  rowsEl.insertAdjacentHTML('beforeend', msfBuildVariantRowHTML(msfVariantNames, false));
}

function msfRemoveVariantRow(btn) {
  const rowsEl = document.getElementById('msf-variant-rows');
  if (rowsEl && rowsEl.querySelectorAll('.msf-variant-row').length <= 1) return;
  btn.closest('.msf-variant-row')?.remove();
}

function msfGetVariantData() {
  const varSection  = document.getElementById('msf-variant-section');
  const hasVariants = varSection && varSection.style.display !== 'none';

  if (!hasVariants) {
    return { variant: undefined, quantity: parseInt(document.getElementById('msf-quantity')?.value) || 1 };
  }

  const rows = document.querySelectorAll('#msf-variant-rows .msf-variant-row');
  const list = [];
  let totalQty = 0;
  rows.forEach(row => {
    const color = row.querySelector('.msf-variant-select')?.value || '';
    const qty   = Math.max(1, parseInt(row.querySelector('.msf-variant-qty')?.value) || 1);
    if (color) {
      for (let i = 0; i < qty; i++) list.push(color);
      totalQty += qty;
    }
  });
  return {
    variant:  list.length ? JSON.stringify(list) : undefined,
    quantity: totalQty || 1,
  };
}

/* POST de UNA línea a /api/manual-whatsapp-sale, con el mismo manejo de
   duplicado (confirm + retry con force) que tenía el flujo de un solo
   producto — ahora reutilizado por línea dentro de submitManualSale. */
async function msfPostLine(payload, force) {
  const res = await fetch('/api/manual-whatsapp-sale', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
    body:    JSON.stringify({ ...payload, force: !!force }),
  });
  const data = await res.json();
  if (!data.ok && data.duplicate_warning) {
    const ids = (data.duplicate_ids || []).join(', ');
    const proceed = confirm(
      `Posible duplicado detectado para "${payload.product_name}".\n\nLead(s) #${ids} ya registrados con el mismo teléfono, producto y valor en las últimas 2 horas.\n\n¿Querés guardar igual?`
    );
    if (proceed) return msfPostLine(payload, true);
    return { ok: false, cancelled: true };
  }
  return data;
}

/* Venta manual con uno o más productos. Decisión: CADA producto crea su
   propio lead en D1 vía /api/manual-whatsapp-sale (una llamada por línea,
   secuencial) — reutiliza sin cambios el stock/CAPI/Dam Finanzas que ya
   existían para una sola venta, en vez de rearmar ese endpoint para un
   carrito multi-item. Al terminar, arma UN mensaje de WhatsApp combinado
   con todos los productos y lo abre para el teléfono del cliente. */
async function submitManualSale(sendCapi, force) {
  const errEl = document.getElementById('msf-error');
  if (errEl) { errEl.style.display = 'none'; }

  const name          = document.getElementById('msf-name')?.value.trim();
  const phone         = document.getElementById('msf-phone')?.value.trim();
  const productSlug   = document.getElementById('msf-product')?.value;
  const { variant, quantity } = msfGetVariantData();
  const value         = parseFloat(document.getElementById('msf-value')?.value);
  const paymentMethod = document.getElementById('msf-payment')?.value;
  const city          = document.getElementById('msf-city')?.value.trim();
  const sourceType    = document.getElementById('msf-source')?.value;
  const observation   = document.getElementById('msf-observation')?.value.trim();
  const confirmed     = document.getElementById('msf-confirmed')?.checked;
  const deductStock   = document.getElementById('msf-deduct-stock')?.checked ?? true;
  const campaignId    = document.getElementById('msf-campaign-id')?.value.trim();
  const campaignName  = document.getElementById('msf-campaign-name')?.value.trim();
  const adsetId       = document.getElementById('msf-adset-id')?.value.trim();
  const adsetName     = document.getElementById('msf-adset-name')?.value.trim();
  const adId          = document.getElementById('msf-ad-id')?.value.trim();
  const adName        = document.getElementById('msf-ad-name')?.value.trim();

  if (!name)                             return showMsfError('Nombre requerido');
  if (!phone)                            return showMsfError('Teléfono requerido');
  if (!productSlug)                      return showMsfError('Seleccioná un producto');
  if (!value || isNaN(value) || value <= 0) return showMsfError('Valor total inválido');
  if (!paymentMethod)                    return showMsfError('Método de pago requerido');
  if (!sourceType)                       return showMsfError('Fuente requerida');
  if (sendCapi && !confirmed)            return showMsfError('Confirmá que la compra fue real y pagada para enviar a Meta');
  if (msfVariantNames.length && !variant) return showMsfError('Seleccioná al menos una variante');

  const extraLines = msfGetExtraLines();
  for (const l of extraLines) {
    if (!l.price || l.price <= 0) return showMsfError(`Precio inválido para "${l.name}"`);
  }

  const productObj   = MANUAL_PRODUCTS.find(p => p.slug === productSlug);
  const product_name = productObj ? productObj.name : productSlug;

  const sharedFields = {
    name, phone, payment_method: paymentMethod,
    source_type: sourceType, confirmed, send_capi: sendCapi,
    deduct_stock: deductStock,
    city: city || undefined, observation: observation || undefined,
    campaign_id:   campaignId   || undefined,
    campaign_name: campaignName || undefined,
    adset_id:      adsetId      || undefined,
    adset_name:    adsetName    || undefined,
    ad_id:         adId         || undefined,
    ad_name:       adName       || undefined,
  };

  const lines = [
    { product_name, product_slug: productSlug, value, quantity, variant: variant || undefined },
    ...extraLines.map(l => ({ product_name: l.name, product_slug: l.slug, value: l.lineTotal, quantity: l.qty, variant: undefined })),
  ];

  const btnId = sendCapi ? 'msf-btn-capi' : 'msf-btn-save';
  const btn   = document.getElementById(btnId);
  if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }

  const results = [];
  try {
    for (const line of lines) {
      const data = await msfPostLine({ ...sharedFields, ...line }, force);
      if (data.cancelled) return;
      if (!data.ok) { showMsfError(`"${line.product_name}": ${data.error || 'Error desconocido'}`); return; }
      results.push(data);
    }
  } catch (_) {
    showMsfError('Error de red — verificá la conexión');
    return;
  } finally {
    if (btn) {
      btn.disabled    = false;
      btn.textContent = sendCapi ? 'Guardar + Enviar CAPI' : 'Solo guardar';
    }
  }

  const grandTotal = lines.reduce((s, l) => s + (Number(l.value) || 0), 0);
  let msg = `${results.length} venta(s) registrada(s) (#${results.map(r => r.sale_id).join(', #')}).`;
  const stockErr = results.find(r => r.stock_error);
  if (stockErr) msg += `\nAlgún producto no descontó stock: ${stockErr.stock_error}`;
  if (sendCapi) {
    const capiErr = results.find(r => r.capi_status === 'error');
    msg += capiErr ? `\nCAPI con error en algún producto: ${(capiErr.capi_error || '').slice(0, 120)}` : '\nPurchase enviado a Meta correctamente.';
  }
  alert(msg);

  /* Mensaje de WhatsApp combinado — al teléfono del cliente registrado */
  const waText = [
    `Total: Gs. ${grandTotal.toLocaleString('es-PY')}`,
    'Productos:',
    ...lines.map(l => `- ${l.product_name} x${l.quantity}: Gs. ${Number(l.value).toLocaleString('es-PY')}`),
    `Nombre: ${name}`,
    `Teléfono: ${phone}`,
    `Método de pago: ${paymentMethod}`,
    ...(city ? [`Ciudad: ${city}`] : []),
    '',
    'Dam Vertex — Confirmación de pedido',
  ].join('\n');
  const waPhone = normalizePhone(phone) || phone.replace(/\D/g, '');
  window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(waText)}`, '_blank', 'noopener');

  closeManualSaleModal();
  loadLeads();
}

function renderProductRanking(leads) {
  const el = document.getElementById('dash-ranking');
  if (!el) return;
  /* Agrupar por product_slug (fuente de verdad) con fallback a abbrev por nombre */
  const map = {};
  const nameMap = {};
  leads.filter(l => l.status === 'purchased').forEach(l => {
    const k = l.product_slug || abbrevProduct(l.product_name);
    if (!map[k]) { map[k] = { units: 0, revenue: 0 }; nameMap[k] = l.product_name || k; }
    map[k].units   += Number(l.quantity) || 1;
    map[k].revenue += Number(l.value)    || 0;
  });
  /* Usar productos activos como filas; si no están cargados, usar los slugs con ventas */
  const prodEntries = _activeProducts.length > 0
    ? _activeProducts.map(p => ({ key: p.slug, name: p.name }))
    : Object.keys(map).map(k => ({ key: k, name: nameMap[k] || k }));
  const rows = prodEntries
    .map(p => ({ name: p.name, ...(map[p.key] || { units: 0, revenue: 0 }) }))
    .sort((a, b) => b.units - a.units);
  const maxU = Math.max(...rows.map(r => r.units), 1);
  el.innerHTML = rows.map(r => `
    <div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
        <span style="color:#fff;font-weight:600">${r.name}</span>
        <span style="color:rgba(255,255,255,.4)">${r.units} uds</span>
      </div>
      <div style="height:6px;background:rgba(255,255,255,.06);border-radius:3px;overflow:hidden">
        <div style="height:100%;width:${Math.round(r.units / maxU * 100)}%;background:#3b82f6;border-radius:3px"></div>
      </div>
      <div style="font-size:10px;color:rgba(255,255,255,.3);margin-top:2px">Gs. ${r.revenue.toLocaleString('es-PY')}</div>
    </div>`).join('');
}

/* =========================================================
   Clientes Bloqueados
   ========================================================= */

let _pendingBlockLeadId = null;

/* Abre el modal de motivo de bloqueo */
function blockCustomer(id) {
  const lead = allLeads.find(l => l.id === id);
  if (!lead) return;
  _pendingBlockLeadId = id;

  const nameEl  = document.getElementById('block-modal-name');
  const phoneEl = document.getElementById('block-modal-phone');
  if (nameEl)  nameEl.textContent  = lead.name  || '—';
  if (phoneEl) phoneEl.textContent = lead.phone || '—';

  const reasonSel = document.getElementById('block-reason-select');
  const notesEl   = document.getElementById('block-notes');
  if (reasonSel) reasonSel.value = '';
  if (notesEl)   notesEl.value   = '';

  const errEl = document.getElementById('block-modal-err');
  if (errEl) errEl.style.display = 'none';

  const modal = document.getElementById('block-customer-modal');
  if (modal) modal.style.display = 'flex';
}

function closeBlockModal() {
  _pendingBlockLeadId = null;
  const modal = document.getElementById('block-customer-modal');
  if (modal) modal.style.display = 'none';
}

async function confirmBlock() {
  const id      = _pendingBlockLeadId;
  const reason  = document.getElementById('block-reason-select')?.value  || '';
  const notes   = document.getElementById('block-notes')?.value?.trim()  || '';
  const errEl   = document.getElementById('block-modal-err');
  const btn     = document.getElementById('block-confirm-btn');

  if (!reason) {
    if (errEl) { errEl.textContent = 'Seleccioná un motivo.'; errEl.style.display = 'block'; }
    return;
  }
  if (errEl) errEl.style.display = 'none';
  if (btn) btn.disabled = true;

  try {
    const res  = await fetch('/api/blocked-customers', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ lead_id: id, reason, notes }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      closeBlockModal();
      alert('Cliente bloqueado. No podrá enviar nuevos pedidos desde ese teléfono/dispositivo.');
      loadLeads();
    } else if (data.error === 'already_blocked') {
      closeBlockModal();
      alert('Este cliente ya está bloqueado activamente.');
    } else {
      if (errEl) { errEl.textContent = 'Error: ' + (data.error || 'desconocido'); errEl.style.display = 'block'; }
    }
  } catch (_) {
    if (errEl) { errEl.textContent = 'Error de red.'; errEl.style.display = 'block'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* Cargar y renderizar la lista de bloqueados */
async function loadBlockedCustomers() {
  const tbody = document.getElementById('blocked-tbody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--muted)">Cargando…</td></tr>';

  try {
    const res  = await fetch('/api/blocked-customers', {
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'error');
    renderBlockedCustomers(data.blocks || []);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--red)">Error: ${esc(err.message)}</td></tr>`;
  }
}

function renderBlockedCustomers(blocks) {
  const tbody = document.getElementById('blocked-tbody');
  if (!tbody) return;

  if (!blocks.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--muted)">Sin clientes bloqueados</td></tr>';
    return;
  }

  tbody.innerHTML = blocks.map(b => {
    const statusBadge = b.active
      ? '<span class="badge badge-cancelled">Bloqueado</span>'
      : '<span class="badge" style="background:rgba(255,255,255,.06);color:rgba(255,255,255,.35)">Desbloqueado</span>';

    const unblockBtn = b.active
      ? `<button onclick="unblockCustomer(${b.id})"
           style="background:rgba(74,222,128,.1);border:1px solid rgba(74,222,128,.3);color:#4ade80;font-size:11px;padding:4px 10px;border-radius:6px;cursor:pointer;font-family:inherit">
           Desbloquear
         </button>`
      : `<button onclick="deleteBlockRecord(${b.id})"
           style="background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.3);color:#f87171;font-size:11px;padding:4px 10px;border-radius:6px;cursor:pointer;font-family:inherit">
           Eliminar
         </button>`;

    return `<tr>
      <td>${esc(b.name || '—')}</td>
      <td>${esc(b.phone || '—')}</td>
      <td style="font-size:11px;color:rgba(255,255,255,.45)">${esc(b.reason || '—')}${b.notes ? `<br><span style="font-size:10px;color:rgba(255,255,255,.25)">${esc(b.notes)}</span>` : ''}</td>
      <td>${statusBadge}</td>
      <td style="font-size:11px;color:rgba(255,255,255,.35)">${fmtDateShort(b.created_at)}</td>
      <td>${unblockBtn}</td>
    </tr>`;
  }).join('');
}

async function unblockCustomer(blockId) {
  if (!confirm('¿Desbloquear a este cliente? Podrá volver a enviar pedidos.')) return;

  try {
    const res  = await fetch(`/api/blocked-customers?id=${blockId}`, {
      method:  'DELETE',
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      loadBlockedCustomers();
    } else {
      alert('Error al desbloquear: ' + (data.error || res.status));
    }
  } catch (_) {
    alert('Error de red');
  }
}

async function deleteBlockRecord(blockId) {
  if (!confirm('¿Eliminar este registro permanentemente?')) return;
  try {
    const res  = await fetch(`/api/blocked-customers?id=${blockId}&hard=1`, {
      method:  'DELETE',
      headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` },
    });
    const data = await res.json();
    if (res.ok && data.ok) {
      loadBlockedCustomers();
    } else {
      alert('Error al eliminar: ' + (data.error || res.status));
    }
  } catch (_) {
    alert('Error de red');
  }
}

/* Bloquear número sin lead — desde formulario manual */
async function submitManualBlock() {
  const phone  = (document.getElementById('mb-phone')?.value  || '').trim();
  const name   = (document.getElementById('mb-name')?.value   || '').trim();
  const reason = (document.getElementById('mb-reason')?.value || '').trim();
  const errEl  = document.getElementById('mb-error');
  const btn    = document.getElementById('mb-submit');

  if (errEl) errEl.style.display = 'none';

  const norm = normalizePhone(phone);
  if (!norm) {
    if (errEl) { errEl.textContent = 'Teléfono inválido. Formatos aceptados: 099X..., 595X..., +595X...'; errEl.style.display = 'block'; }
    return;
  }

  if (btn) btn.disabled = true;

  try {
    const res  = await fetch('/api/blocked-customers', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ phone: norm, name: name || undefined, reason: reason || undefined }),
    });
    const data = await res.json();

    if (data.error === 'already_blocked') {
      if (errEl) { errEl.textContent = 'Número ya bloqueado activamente.'; errEl.style.display = 'block'; }
      return;
    }

    if (res.ok && data.ok) {
      if (document.getElementById('mb-phone'))  document.getElementById('mb-phone').value  = '';
      if (document.getElementById('mb-name'))   document.getElementById('mb-name').value   = '';
      if (document.getElementById('mb-reason')) document.getElementById('mb-reason').value = '';
      const msg = data.reactivated ? `Bloqueo reactivado — ${norm}` : `Número bloqueado — ${norm}`;
      alert(msg);
      loadBlockedCustomers();
    } else {
      if (errEl) { errEl.textContent = 'Error: ' + (data.error || 'desconocido'); errEl.style.display = 'block'; }
    }
  } catch (_) {
    if (errEl) { errEl.textContent = 'Error de red.'; errEl.style.display = 'block'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('block-customer-modal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeBlockModal();
  });
  document.getElementById('block-refresh-btn')?.addEventListener('click', loadBlockedCustomers);
});

/* =========================================================
   Delivery — Panel de distribución de envíos
   ========================================================= */

let shippingDate       = getParaguayDateLocal();
let shippingRangeMode  = 'today';   // 'today'|'yesterday'|'custom'|'all'|'this_month'|'last_month'
let shippingTypeFilter = 'all';     // 'all'|'delivery'|'encomienda'
let _shippingRows      = {};
let _allShippingRows   = [];

function setShipDateActive(id) {
  ['ship-date-all','ship-date-today','ship-date-yesterday','ship-date-this-month'].forEach(bid => document.getElementById(bid)?.classList.remove('date-btn--active'));
  document.getElementById(id)?.classList.add('date-btn--active');
  const dp = document.getElementById('ship-date-picker');
  if (dp) dp.value = '';
}

function setShipTypeActive(id) {
  ['ship-type-all','ship-type-delivery','ship-type-encomienda'].forEach(bid => document.getElementById(bid)?.classList.remove('date-btn--active'));
  document.getElementById(id)?.classList.add('date-btn--active');
}

function _resetShipTypeFilter() {
  shippingTypeFilter = 'all';
  setShipTypeActive('ship-type-all');
}

function getParaguayDateLocal(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Asuncion',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function initShippingPanel() {
  shippingDate      = getParaguayDateLocal();
  shippingRangeMode = 'today';
  const todayStr    = shippingDate;
  const yestStr     = getParaguayDateLocal(new Date(Date.now() - 86400000));

  document.getElementById('ship-date-all')?.addEventListener('click', () => {
    shippingRangeMode = 'all';
    _resetShipTypeFilter();
    setShipDateActive('ship-date-all');
    loadShippingStats();
  });

  document.getElementById('ship-date-today')?.addEventListener('click', () => {
    shippingRangeMode = 'today';
    shippingDate      = todayStr;
    _resetShipTypeFilter();
    setShipDateActive('ship-date-today');
    loadShippingStats();
  });

  document.getElementById('ship-date-yesterday')?.addEventListener('click', () => {
    shippingRangeMode = 'yesterday';
    shippingDate      = yestStr;
    _resetShipTypeFilter();
    setShipDateActive('ship-date-yesterday');
    loadShippingStats();
  });

  document.getElementById('ship-date-this-month')?.addEventListener('click', () => {
    shippingRangeMode = 'this_month';
    _resetShipTypeFilter();
    setShipDateActive('ship-date-this-month');
    loadShippingStats();
  });

  document.getElementById('ship-date-picker')?.addEventListener('change', e => {
    if (e.target.value) {
      shippingRangeMode = 'custom';
      shippingDate      = e.target.value;
      _resetShipTypeFilter();
      ['ship-date-all','ship-date-today','ship-date-yesterday','ship-date-this-month'].forEach(bid => document.getElementById(bid)?.classList.remove('date-btn--active'));
      loadShippingStats();
    }
  });

  document.getElementById('ship-type-all')?.addEventListener('click', () => {
    shippingTypeFilter = 'all';
    setShipTypeActive('ship-type-all');
    renderShippingHistory(_allShippingRows);
  });

  document.getElementById('ship-type-delivery')?.addEventListener('click', () => {
    shippingTypeFilter = 'delivery';
    setShipTypeActive('ship-type-delivery');
    renderShippingHistory(_allShippingRows);
  });

  document.getElementById('ship-type-encomienda')?.addEventListener('click', () => {
    shippingTypeFilter = 'encomienda';
    setShipTypeActive('ship-type-encomienda');
    renderShippingHistory(_allShippingRows);
  });
}

async function loadShippingStats() {
  const countEl  = document.getElementById('shipping-purchased-count');
  const statusEl = document.getElementById('shipping-status');
  if (countEl)  countEl.textContent = '…';
  if (statusEl) { statusEl.style.color = ''; statusEl.textContent = ''; }

  const isSingleDay = shippingRangeMode === 'today' || shippingRangeMode === 'yesterday' || shippingRangeMode === 'custom';

  let url;
  if (shippingRangeMode === 'this_month') {
    url = `/api/delivery-shipping?month=${getParaguayDateLocal().slice(0, 7)}`;
  } else if (shippingRangeMode === 'last_month') {
    const py   = getParaguayDateLocal();
    const [yr, mo] = py.split('-').map(Number);
    const lmStr = mo === 1 ? `${yr - 1}-12` : `${yr}-${String(mo - 1).padStart(2, '0')}`;
    url = `/api/delivery-shipping?month=${lmStr}`;
  } else if (shippingRangeMode === 'all') {
    url = '/api/delivery-shipping?all=1';
  } else {
    url = `/api/delivery-shipping?date=${shippingDate}`;
  }

  try {
    const res  = await fetch(url, { headers: { 'Authorization': `Bearer ${AUTH_TOKEN}` } });
    const data = await res.json();
    if (data.ok) {
      if (isSingleDay) {
        if (countEl) countEl.textContent = data.purchasedCount ?? '—';
        const di = document.getElementById('shipping-delivery-input');
        const ei = document.getElementById('shipping-encomienda-input');
        if (data.history) {
          const h = data.history;
          if (di) di.value = h.delivery_amount   > 0 ? h.delivery_amount   : '';
          if (ei) ei.value = h.encomienda_amount  > 0 ? h.encomienda_amount : '';
        } else {
          if (di) di.value = '';
          if (ei) ei.value = '';
        }
        updateShippingPerSale();
        renderShippingHistory((data.recentHistory || []).filter(r => r.date === shippingDate));
      } else {
        if (countEl) countEl.textContent = '—';
        renderShippingHistory(data.recentHistory || []);
      }
    } else {
      if (countEl) countEl.textContent = '?';
    }
  } catch (_) {
    if (countEl) countEl.textContent = '?';
  }
}

function updateShippingPerSale() {
  const countEl     = document.getElementById('shipping-purchased-count');
  const perSaleEl   = document.getElementById('shipping-per-sale');
  const totalDisplay = document.getElementById('shipping-total-display');
  const delivery    = parseFloat(document.getElementById('shipping-delivery-input')?.value)   || 0;
  const encomienda  = parseFloat(document.getElementById('shipping-encomienda-input')?.value) || 0;
  const total       = delivery + encomienda;
  const count       = parseInt(countEl?.textContent) || 0;
  const perSale     = count > 0 && total > 0 ? Math.round(total / count) : 0;

  if (totalDisplay) totalDisplay.textContent = 'Gs. ' + total.toLocaleString('es-PY');
  if (perSaleEl) perSaleEl.textContent = count > 0 && total > 0
    ? 'Gs. ' + perSale.toLocaleString('es-PY')
    : '—';
}

function renderShippingHistory(rows) {
  _allShippingRows = rows;
  _shippingRows    = {};
  rows.forEach(r => { _shippingRows[r.date] = r; });

  /* Filtrar por tipo solo para visualización */
  let displayRows = rows;
  if (shippingTypeFilter === 'delivery')   displayRows = rows.filter(r => (r.delivery_amount   || 0) > 0);
  if (shippingTypeFilter === 'encomienda') displayRows = rows.filter(r => (r.encomienda_amount  || 0) > 0);

  /* Título */
  const titleEl = document.getElementById('shipping-history-title');
  if (titleEl) {
    const TITLES = {
      all: 'Historial reciente', today: 'Historial', yesterday: 'Historial',
      custom: 'Historial', this_month: 'Este mes', last_month: 'Mes anterior',
    };
    titleEl.textContent = TITLES[shippingRangeMode] || 'Historial';
  }

  renderShippingSummary(displayRows);

  const container = document.getElementById('shipping-history-list');
  if (!container) return;
  if (!displayRows.length) {
    container.innerHTML = '<p style="padding:14px 8px;color:rgba(255,255,255,.25);text-align:center;font-size:11px;margin:0">Sin historial</p>';
    return;
  }
  const fmt = n => Number(n || 0).toLocaleString('es-PY');
  container.innerHTML = displayRows.map(r => {
    const label = fmtShipDate(r.date);
    return `
    <div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06);border-radius:8px;padding:12px 14px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:13px;font-weight:700;color:#fff">${label}</span>
        <span style="font-size:14px;font-weight:700;color:#60a5fa">Gs. ${fmt(r.total_shipping)}</span>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 12px;font-size:11px;color:rgba(255,255,255,.5);margin-bottom:10px">
        <span>Delivery: ${r.delivery_amount > 0 ? 'Gs. ' + fmt(r.delivery_amount) : '—'}</span>
        <span>Recibidos: ${r.purchased_count || 0}</span>
        <span>Encom./Bolt: ${r.encomienda_amount > 0 ? 'Gs. ' + fmt(r.encomienda_amount) : '—'}</span>
        <span>C/venta: ${r.per_sale > 0 ? 'Gs. ' + fmt(r.per_sale) : '—'}</span>
      </div>
      <div style="display:flex;gap:8px">
        <button onclick="editShippingRow('${r.date}')"
          style="flex:1;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.7);font-size:11px;padding:6px 10px;border-radius:6px;cursor:pointer;font-family:inherit">
          Editar
        </button>
        <button onclick="deleteShippingRow('${r.date}')"
          style="flex:1;background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.2);color:#f87171;font-size:11px;padding:6px 10px;border-radius:6px;cursor:pointer;font-family:inherit">
          Eliminar
        </button>
      </div>
    </div>`;
  }).join('');
}

function renderShippingSummary(rows) {
  const el = document.getElementById('shipping-summary');
  if (!el) return;
  if (!rows.length) { el.style.display = 'none'; return; }

  const totalDelivery   = rows.reduce((a, r) => a + Number(r.delivery_amount   || 0), 0);
  const totalEncomienda = rows.reduce((a, r) => a + Number(r.encomienda_amount  || 0), 0);
  const total           = rows.reduce((a, r) => a + Number(r.total_shipping     || 0), 0);
  const count           = rows.length;
  const fmt = n => n.toLocaleString('es-PY');

  let html = `<div style="display:flex;gap:10px 18px;flex-wrap:wrap;align-items:center">`;
  if (shippingTypeFilter !== 'encomienda') {
    html += `<span style="font-size:12px;color:rgba(255,255,255,.5)">Delivery: <strong style="color:#fff">Gs. ${fmt(totalDelivery)}</strong></span>`;
  }
  if (shippingTypeFilter !== 'delivery') {
    html += `<span style="font-size:12px;color:rgba(255,255,255,.5)">Encomienda: <strong style="color:#fff">Gs. ${fmt(totalEncomienda)}</strong></span>`;
  }
  if (shippingTypeFilter === 'all') {
    html += `<span style="font-size:12px;color:rgba(255,255,255,.5)">Total: <strong style="color:#60a5fa">Gs. ${fmt(total)}</strong></span>`;
  }
  html += `<span style="font-size:11px;color:rgba(255,255,255,.3);margin-left:auto">${count} reg.</span>`;
  html += `</div>`;

  el.innerHTML = html;
  el.style.display = '';
}

async function applyShipping() {
  const statusEl   = document.getElementById('shipping-status');
  const btn        = document.getElementById('shipping-apply-btn');
  const delivery   = Math.max(0, parseFloat(document.getElementById('shipping-delivery-input')?.value)   || 0);
  const encomienda = Math.max(0, parseFloat(document.getElementById('shipping-encomienda-input')?.value) || 0);
  const total      = delivery + encomienda;

  const totalFmt     = total.toLocaleString('es-PY');
  const deliveryFmt  = delivery.toLocaleString('es-PY');
  const encomiendaFmt = encomienda.toLocaleString('es-PY');

  const confirmed = confirm(
    total === 0
      ? `¿Eliminar costos de envío de todos los reportes del ${shippingDate}?`
      : `¿Distribuir Gs. ${totalFmt} entre las ventas del ${shippingDate}?\n\nDelivery: Gs. ${deliveryFmt}\nEncomienda: Gs. ${encomiendaFmt}`
  );
  if (!confirmed) return;

  if (btn) { btn.disabled = true; btn.textContent = 'Aplicando…'; }
  if (statusEl) { statusEl.style.color = ''; statusEl.textContent = ''; }

  try {
    const res = await fetch('/api/delivery-shipping', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ date: shippingDate, deliveryAmount: delivery, encomiendaAmount: encomienda }),
    });
    const data = await res.json();

    if (data.ok) {
      const df    = data.damFinanzas || {};
      const count = df.count || 0;
      const msg   = count > 0
        ? `✓ Gs. ${totalFmt} distribuidos entre ${count} reportes en Dam Finanzas (Gs. ${(df.perSale || 0).toLocaleString('es-PY')} c/u).`
        : `✓ Sin reportes en Dam Finanzas para ${shippingDate} (${data.purchasedCount || 0} compra(s) en DAM Vertex).`;
      if (statusEl) { statusEl.style.color = '#4ade80'; statusEl.textContent = msg; }
      loadShippingStats();
    } else {
      if (statusEl) { statusEl.style.color = '#f87171'; statusEl.textContent = 'Error: ' + (data.error || 'desconocido'); }
    }
  } catch (_) {
    if (statusEl) { statusEl.style.color = '#f87171'; statusEl.textContent = 'Error de red. Verificá la conexión.'; }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Aplicar a reportes'; }
  }
}

function editShippingRow(date) {
  const r = _shippingRows[date];
  if (!r) return;
  shippingRangeMode = 'custom';
  ['ship-date-all','ship-date-today','ship-date-yesterday','ship-date-this-month'].forEach(id => {
    document.getElementById(id)?.classList.remove('date-btn--active');
  });
  shippingDate = r.date;
  const di       = document.getElementById('shipping-delivery-input');
  const ei       = document.getElementById('shipping-encomienda-input');
  const todayStr = getParaguayDateLocal();
  const yestStr  = getParaguayDateLocal(new Date(Date.now() - 86400000));
  if (di) di.value = r.delivery_amount   > 0 ? r.delivery_amount   : '';
  if (ei) ei.value = r.encomienda_amount > 0 ? r.encomienda_amount : '';
  document.getElementById('ship-date-today')?.classList.toggle('date-btn--active', r.date === todayStr);
  document.getElementById('ship-date-yesterday')?.classList.toggle('date-btn--active', r.date === yestStr);
  const dp = document.getElementById('ship-date-picker');
  if (dp) dp.value = (r.date !== todayStr && r.date !== yestStr) ? r.date : '';
  updateShippingPerSale();
  document.getElementById('shipping-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function deleteShippingRow(date) {
  const label     = fmtShipDate(date);
  const confirmed = confirm(`¿Eliminar costos de envío del ${label} (${date}) de todos los reportes en Dam Finanzas?`);
  if (!confirmed) return;
  const statusEl = document.getElementById('shipping-status');
  if (statusEl) { statusEl.style.color = ''; statusEl.textContent = 'Eliminando…'; }
  try {
    const res = await fetch('/api/delivery-shipping', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${AUTH_TOKEN}` },
      body:    JSON.stringify({ date, deliveryAmount: 0, encomiendaAmount: 0 }),
    });
    const data = await res.json();
    if (data.ok) {
      if (statusEl) { statusEl.style.color = '#4ade80'; statusEl.textContent = `✓ Costos de ${label} eliminados de Dam Finanzas.`; }
      loadShippingStats();
    } else {
      if (statusEl) { statusEl.style.color = '#f87171'; statusEl.textContent = 'Error: ' + (data.error || 'desconocido'); }
    }
  } catch (_) {
    if (statusEl) { statusEl.style.color = '#f87171'; statusEl.textContent = 'Error de red.'; }
  }
}
