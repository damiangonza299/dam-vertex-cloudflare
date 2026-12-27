(function () {
  'use strict';

  /* Ciudades NO cubiertas por Kangaroo → van a WA_NUMBER_EXTERIOR */
  var WA_NUMBER_EXTERIOR = '595993471550';
  /* Ciudades SÍ cubiertas por Kangaroo → van a WA_NUMBER_COVERED (confirmación) */
  var WA_NUMBER_COVERED  = '595995688352';

  var VALID_CITIES = [
    // Alto Paraná
    'ciudad del este','colonia iguazu','hernan darias','juan leon mallorquin',
    'minga iguazu','presidente franco','san alberto','santa rita iguazu',
    // Amambay
    'pedro juan caballero',
    // Caaguazú
    'caaguazu','coronel oviedo','felix perez cardoso','mauricio jose troche',
    'natalicio talavera','repatriacion','san jose de los arroyos','yataiti del norte',
    // Central
    'asuncion','luque','san lorenzo','capiata','lambare','fernando de la mora',
    'limpio','nemby','villa elisa','mariano roque alonso','ita','ypane','aregua',
    'itaugua','nueva italia central','guarambare','juan de mena','ypacarai','villeta',
    'san antonio',
    // Cordillera
    'altos','atira','caacupe','caraguatay','emboscada','eusebio ayala',
    'itacurubi de la cordillera','loma grande','nueva italia','piribebuy',
    'san bernardino','santa elena','tobati','tupacai',
    // Guairá
    'borja','bocayatu','villarrica',
    // Itapúa
    'encarnacion',
    // Paraguarí
    'carapegua','escobar','general bernardino caballero',
    'paraguari','pirayu','sapucai','yaguaron',
    // Presidente Hayes
    'benjamin aceval','remansito','villa hayes',
  ];

  function normalizeCity(str) {
    if (!str) return '';
    return str.toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .trim().replace(/\s+/g, ' ');
  }

  function isCityCovered(city) {
    if (!city) return false;
    var n = normalizeCity(city);
    return VALID_CITIES.some(function (c) { return normalizeCity(c) === n; });
  }

  function buildMsg(body) {
    var city = (body.city || '').trim();
    var express = !!body.express;
    var lines = [
      'NUEVO PEDIDO DAM VERTEX ✅',
      'Total: Gs. ' + Number(body.value || 0).toLocaleString('es-PY') + (express ? ' (express incluido)' : ''),
    ];
    lines.push('Producto: ' + (body.product_name || body.product_slug || ''));
    lines.push('Nombre: ' + (body.name || ''));
    lines.push('Teléfono: ' + (body.phone || ''));
    lines.push('Ciudad: ' + (city || '(no especificada)'));
    lines.push('Cantidad: ' + (body.quantity || 1));
    if (body.street) lines.push('Dirección: ' + body.street);
    return lines.join('\n');
  }

  var _pendingWaUrl = null;

  /* Intercepta fetch a /api/dcanp-lead:
     - Ciudad cubierta  → WA_NUMBER_COVERED  (confirmación logística)
     - Ciudad no cubierta → WA_NUMBER_EXTERIOR (flujo interior, igual que antes) */
  var _origFetch = window.fetch.bind(window);
  window.fetch = async function (url, opts) {
    var res = await _origFetch(url, opts);
    if (typeof url === 'string' && url === '/api/dcanp-lead') {
      try {
        var body = JSON.parse((opts && opts.body) || '{}');
        var covered = isCityCovered(body.city);
        var waNumber = covered ? WA_NUMBER_COVERED : WA_NUMBER_EXTERIOR;
        _pendingWaUrl = 'https://wa.me/' + waNumber + '?text=' + encodeURIComponent(buildMsg(body));
        /* Pre-ocultar el div de éxito antes de que el landing pueda mostrarlo
           → evita el flash blanco antes del redirect a WA */
        document.querySelectorAll('.dcanp-success').forEach(function(el) {
          el.style.setProperty('display', 'none', 'important');
        });
      } catch (_) {}
    }
    return res;
  };

  /* Observa la pantalla de éxito DCANP: si se activa y hay pendiente → redirige a WA */
  function redirectIfPending(el) {
    if (!_pendingWaUrl) return;
    var url = _pendingWaUrl;
    _pendingWaUrl = null;
    try { el.style.display = 'none'; el.classList.remove('visible'); } catch (_) {}
    window.location.href = url;
  }

  function observe() {
    var obs = new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        var el = m.target;
        /* Patrón 1: .dcanp-success con clase 'visible' */
        if (m.attributeName === 'class' && el.classList.contains('dcanp-success') && el.classList.contains('visible')) {
          redirectIfPending(el);
        }
        /* Patrón 2: .dcanp-success con style.display cambiado a visible */
        if (m.attributeName === 'style') {
          var d = el.style.display;
          if (d && d !== 'none') redirectIfPending(el);
        }
      });
    });

    var byClass = document.querySelectorAll('.dcanp-success');
    byClass.forEach(function (el) {
      obs.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    });

    var byId = document.getElementById('dcanp-success');
    if (byId && !byId.classList.contains('dcanp-success')) {
      obs.observe(byId, { attributes: true, attributeFilter: ['style'] });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observe);
  } else {
    observe();
  }
})();
