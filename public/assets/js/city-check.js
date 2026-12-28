(function () {
  'use strict';

  /* Ciudades NO cubiertas por Kangaroo → van a WA_NUMBER_EXTERIOR */
  var WA_NUMBER_EXTERIOR = '595993471550';
  /* Ciudades SÍ cubiertas por Kangaroo → van a WA_NUMBER_COVERED (confirmación) */
  var WA_NUMBER_COVERED  = '595995688352';

  /* Ciudades cubiertas, por departamento. Incluye grafías viejas y correctas
     de la misma ciudad, y abreviaturas inequívocas. */
  var VALID_CITIES = {
    'alto parana': [
      'ciudad del este','cde','colonia iguazu','colonia yguazu','yguazu',
      'hernan darias','hernandarias','juan leon mallorquin',
      'minga iguazu','minga guazu','presidente franco','pdte franco','pfranco',
      'san alberto','santa rita iguazu','santa rita',
    ],
    'amambay': ['pedro juan caballero','pjc'],
    'caaguazu': [
      'caaguazu','coronel oviedo','cnel oviedo','oviedo',
      'felix perez cardoso','felix perez cardozo','mauricio jose troche',
      'natalicio talavera','repatriacion','san jose de los arroyos',
      'yataiti del norte','yataity del norte',
    ],
    'central': [
      'asuncion','asu','luque','san lorenzo','capiata','lambare','lamb',
      'fernando de la mora','fdo de la mora','fdo mora','fernando mora','fdm',
      'limpio','nemby','nembi','villa elisa','mariano roque alonso','mra',
      'ita','ypane','aregua','itaugua','nueva italia central','guarambare',
      'j augusto saldivar','julian augusto saldivar','augusto saldivar','saldivar',
      'juan de mena','ypacarai','villeta','san antonio',
    ],
    'cordillera': [
      'altos','atira','atyra','caacupe','caraguatay','karaguatay','emboscada',
      'eusebio ayala','itacurubi de la cordillera','loma grande','nueva italia',
      'piribebuy','san bernardino','san berni','santa elena','tobati','tupacai',
    ],
    'guaira': ['borja','bocayatu','mbocayaty','villarrica'],
    'itapua': ['encarnacion'],
    'paraguari': [
      'carapegua','escobar','general bernardino caballero','gral bernardino caballero',
      'paraguari','pirayu','sapucai','yaguaron',
    ],
    'presidente hayes': ['benjamin aceval','remansito','villa hayes'],
  };

  /* Ciudades que la gente ubica también en otro departamento */
  var ALSO_IN = {
    'juan de mena': 'cordillera', 'ypacarai': 'cordillera', 'nueva italia': 'central',
    'felix perez cardoso': 'guaira', 'felix perez cardozo': 'guaira',
    'natalicio talavera': 'guaira', 'yataiti del norte': 'san pedro', 'yataity del norte': 'san pedro',
  };

  /* Lo que puede acompañar a la ciudad ("San Lorenzo, Central"). '' = país, no filtra. */
  var PLACES = { 'paraguay': '', 'py': '', 'asuncion': 'central', 'gran asuncion': 'central',
    'capital': 'central', 'pdte hayes': 'presidente hayes', 'chaco': 'presidente hayes' };
  ['alto paraguay','alto parana','amambay','boqueron','caaguazu','caazapa','canindeyu','central',
   'concepcion','cordillera','guaira','itapua','misiones','neembucu','paraguari',
   'presidente hayes','san pedro'].forEach(function (d) { PLACES[d] = d; });
  /* Más largo primero: "gran asuncion" antes que "asuncion" */
  var PLACE_KEYS = Object.keys(PLACES).sort(function (a, b) { return b.length - a.length; });

  var CITY_DEPTS = {};
  Object.keys(VALID_CITIES).forEach(function (dept) {
    VALID_CITIES[dept].forEach(function (c) { CITY_DEPTS[c] = [dept].concat(ALSO_IN[c] || []); });
  });
  function deptsOf(name) {
    return Object.prototype.hasOwnProperty.call(CITY_DEPTS, name) ? CITY_DEPTS[name] : null;
  }

  function normalizeCity(str) {
    if (!str) return '';
    return String(str).toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\./g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  /* Quita departamentos/país del final hasta llegar a una ciudad conocida.
     "san lorenzo central paraguay" → { rest: 'san lorenzo', depts: ['central'] } */
  function stripPlaces(text) {
    var rest = text, depts = [], found = true;
    while (rest && !deptsOf(rest) && found) {
      found = false;
      for (var i = 0; i < PLACE_KEYS.length; i++) {
        var k = PLACE_KEYS[i];
        if (rest === k || rest.slice(-(k.length + 1)) === ' ' + k) {
          if (PLACES[k]) depts.push(PLACES[k]);
          rest = rest.slice(0, rest.length - k.length).trim()
            .replace(/(^| )(departamento|depto|dpto)( del?)?$/, '').trim();
          found = true;
          break;
        }
      }
    }
    return { rest: rest, depts: depts };
  }

  /* Cubierta solo si la ciudad coincide entera; nunca por parecido o parte del
     texto. Lo que viene después de coma, guion, barra o paréntesis tiene que ser
     un departamento (o país) y corresponder a esa ciudad. */
  function isCityCovered(city) {
    var parts = normalizeCity(city).split(/[,;\/()\-\u2013\u2014]+/)
      .map(function (s) { return s.trim(); }).filter(Boolean);
    if (!parts.length) return false;
    var first = stripPlaces(parts[0]);
    var allowed = deptsOf(first.rest);
    if (!allowed) return false;
    var named = first.depts;
    for (var i = 1; i < parts.length; i++) {
      var place = parts[i].replace(/^(departamento|depto|dpto)( del?)? /, '');
      if (Object.prototype.hasOwnProperty.call(PLACES, place)) {
        if (PLACES[place]) named.push(PLACES[place]);
        continue;
      }
      var q = stripPlaces(place);
      if (q.rest) return false;
      named = named.concat(q.depts);
    }
    return named.every(function (d) { return allowed.indexOf(d) !== -1; });
  }

  /* Texto de relleno de un desplegable ("Selecciona una opción", "Elegí tu ciudad").
     Ninguna landing lo tiene: lo escribe el autocompletado del navegador cuando la
     dirección guardada en el teléfono quedó mal cargada desde otra página. */
  function isPlaceholderCity(city) {
    return /^[^a-z0-9]*(seleccion(a|e|ar|en)?|select|elegi|elegir|elige|elija|escoge|escoja|escoger|choose)( |$)|^((tu|mi|su) )?ciudad$/.test(normalizeCity(city));
  }

  /* Antes de que la landing procese el envío: si la ciudad es texto de relleno,
     vaciar el campo y pedirla. El resto del formulario queda como estaba. */
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var input = form && form.querySelector ? form.querySelector('input[name="city"]') : null;
    if (!input || !isPlaceholderCity(input.value)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    input.value = '';
    var msg = form.querySelector('.city-fill-error');
    if (!msg) {
      msg = document.createElement('p');
      msg.className = 'city-fill-error';
      msg.setAttribute('role', 'alert');
      msg.style.cssText = 'color:#c0392b;font-size:13px;font-weight:700;margin:4px 0 0;';
      msg.textContent = 'Escribí el nombre de tu ciudad para confirmar el pedido.';
      input.insertAdjacentElement('afterend', msg);
      input.addEventListener('input', function () { if (input.value) msg.style.display = 'none'; });
    }
    msg.style.display = 'block';
    input.focus({ preventScroll: true });
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, true);

  function buildMsg(body) {
    var city = (body.city || '').trim();
    if (isPlaceholderCity(city)) city = '';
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
