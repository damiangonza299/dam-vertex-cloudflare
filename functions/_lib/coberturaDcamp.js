/* Cobertura de DCAMP Group. Ciudades tomadas de su panel (30/12/2026).

   DCAMP carga solo los pedidos del Sheet si reconoce la ciudad, y acepta nombres
   parecidos. A veces reconoce mal: "Santa Rosa" la toma como Santa Rita,
   "Saltos del Guairá" como Altos y "Pilar, Paraguay" como Paraguarí.
     leerComoDcamp() → la ciudad que va a entender DCAMP
     ciudadDcamp()   → la ciudad correcta, o null si DCAMP no entrega ahí */

export const CIUDADES_DCAMP = [
  'Ciudad del Este', 'Colonia Yguazu', 'Hernandarias', 'Juan León Mallorquín', 'Minga Guazu',
  'Presidente Franco', 'San Alberto', 'Santa Rita', 'Yguazu', 'Caaguazú', 'Coronel Oviedo',
  'Natalicio Talavera', 'Repatriación', 'Aregua', 'Asunción', 'Capiata', 'Fernando de la Mora',
  'Guarambare', 'Ita', 'Itaugua', 'J. Augusto Saldívar', 'Lambare', 'Limpio', 'Luque',
  'Mariano Roque Alonso', 'Ñemby', 'San Antonio', 'San Lorenzo', 'Villa Elisa', 'Villeta',
  'Ypacarai', 'Ypane', 'Altos', 'Atyrá', 'Caacupe', 'Emboscada', 'Eusebio Ayala',
  'Itacurubí de la Cordillera', 'Karaguatay', 'Loma Grande', 'Nueva Italia', 'Piribebuy',
  'San Bernardino', 'Santa Elena', 'Tobatí', 'Mauricio José Troche', 'Mbocayaty', 'Villarrica',
  'Encarnación', 'Cambyretá', 'San Juan del Paraná', 'Carapeguá', 'Escobar',
  'General Bernardino Caballero', 'Paraguarí', 'Pirayú', 'Sapucai', 'Yaguaron',
  'Benjamín Aceval', 'Remansito', 'Villa Hayes',
];

const ALIAS = {
  cde: 'Ciudad del Este', cdeleste: 'Ciudad del Este', cdedeleste: 'Ciudad del Este', ciudadeste: 'Ciudad del Este',
  cneloviedo: 'Coronel Oviedo', coviedo: 'Coronel Oviedo', oviedo: 'Coronel Oviedo',
  augustosaldivar: 'J. Augusto Saldívar', joseaugustosaldivar: 'J. Augusto Saldívar', saldivar: 'J. Augusto Saldívar',
  mallorquin: 'Juan León Mallorquín', mra: 'Mariano Roque Alonso', mroquealonso: 'Mariano Roque Alonso',
  mauriciotroche: 'Mauricio José Troche', mingaguasu: 'Minga Guazu',
  puertopresidentefranco: 'Presidente Franco', ptofranco: 'Presidente Franco', pdtefranco: 'Presidente Franco',
  santahelena: 'Santa Elena', fdo: 'Fernando de la Mora', fdomora: 'Fernando de la Mora',
  fernandomora: 'Fernando de la Mora', fdodelamora: 'Fernando de la Mora',
  slorenzo: 'San Lorenzo', stalorenzo: 'San Lorenzo', asu: 'Asunción', capital: 'Asunción',
};
/* Abreviaturas que DCAMP no conoce */
const ALIAS_PROPIOS = {
  lamb: 'Lambare', fdm: 'Fernando de la Mora', sanberni: 'San Bernardino', eayala: 'Eusebio Ayala',
  mroquealonzo: 'Mariano Roque Alonso', roquealonzo: 'Mariano Roque Alonso', roquealonso: 'Mariano Roque Alonso', mralonzo: 'Mariano Roque Alonso', mralonso: 'Mariano Roque Alonso',
  fndodelamora: 'Fernando de la Mora', marianoralonso: 'Mariano Roque Alonso', pfranco: 'Presidente Franco',
};
const ABREV = {
  pdte: 'presidente', pte: 'presidente', pdt: 'presidente', pres: 'presidente', pto: 'puerto', pt: 'puerto',
  cnel: 'coronel', cnl: 'coronel', gral: 'general', grl: 'general', sta: 'santa', sto: 'santo', sn: 'san',
  mcal: 'mariscal', mal: 'mariscal', dr: 'doctor', fdo: 'fernando', j: 'jose',
};

const norm = s => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const junto = s => norm(s).replace(/ /g, '');
const LISTA = CIUDADES_DCAMP.map(ciudad => ({ ciudad, k: junto(ciudad) }));

function distancia(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/* Mismo orden que usa DCAMP: exacta, abreviatura, contenida, parecida */
export function leerComoDcamp(texto) {
  const g = junto(texto);
  if (!g) return null;
  const palabras = norm(texto).split(' ');
  const largas = palabras.map(p => ABREV[p] || p);
  const l = largas.join('');

  const exacta = LISTA.find(c => c.k === g);
  if (exacta) return exacta.ciudad;
  if (Object.hasOwn(ALIAS, g)) return ALIAS[g];
  const abreviada = LISTA.find(c => c.k === l);
  if (abreviada) return abreviada.ciudad;

  let contenida = null;
  for (const c of LISTA) {
    if (c.k.length >= 5 && (g.includes(c.k) || l.includes(c.k)) && (!contenida || c.k.length > contenida.k.length)) contenida = c;
  }
  if (contenida) return contenida.ciudad;
  for (const p of palabras) if (Object.hasOwn(ALIAS, p)) return ALIAS[p];

  const partes = new Set([g, l]);
  for (let n = 1; n <= 4; n++) {
    for (let i = 0; i + n <= largas.length; i++) partes.add(largas.slice(i, i + n).join(''));
  }
  let mejor = null;
  for (const c of LISTA) {
    const max = c.k.length <= 5 ? 1 : c.k.length <= 9 ? 2 : 3;
    for (const p of partes) {
      if (p.length < 3) continue;
      const d = distancia(p, c.k);
      if (d > max) continue;
      const puntaje = 1 - d / Math.max(p.length, c.k.length);
      if (!mejor || puntaje > mejor.puntaje) mejor = { ciudad: c.ciudad, puntaje };
    }
  }
  return mejor && mejor.puntaje >= 0.75 ? mejor.ciudad : null;
}

/* Lo que confunde a DCAMP: el país, el departamento Alto Paraná y ciudades
   sin cobertura con nombre parecido a una cubierta. */
const RUIDO = /\b(alto (parana|paraguay)|paraguay|py|(departamento|depto|dpto)( de)?)\b/g;
const OTRAS = /\b(santa ?rosa( del? (misiones|aguaray|agua y|monday|mbutuy))?|saltos? del? guaira|alto vera|villa oliva|guazu cua|mbocayaty del yhaguy|(raul )?arsenio oviedo|(jose )?leandro oviedo|nueva asuncion)\b/g;

/* Ciudades de Caaguazú y Paraguarí (departamentos) donde DCAMP no entrega */
const SIN_COBERTURA = new RegExp('^(' + [
  'vaqueria', 'yhu', 'carayao', 'san jose( de los arroyos)?', 'san joaquin', 'la pastora', 'nueva londres',
  'simon bolivar', 'tembiapora', 'tres de febrero', '3 de febrero', 'campo ?9', '(dr |doctor )?j(uan)? ?(e(ulogio)?) estigarribia',
  '(dr |doctor )?(juan manuel frutos|cecilio baez|eulogio estigarribia)', 'pastoreo', 'r ?i ?(tres|3) corrales', 'jose domingo ocampos',
  'felix perez cardozo', 'mbutuy', 'acahay', 'caapucu', 'la colmena', 'mbuyapey', 'quiindy', 'quyquyho',
  '(raul )?arsenio oviedo', 'santa ?rosa', 'yatait[yi] del norte', 'san roque gonzalez( de santa cruz)?', 'tebicuarymi', 'ybycui', 'ybytymi', 'numi',
].join('|') + ')\\b');

export function ciudadDcamp(texto) {
  /* "Yhú, Caaguazú": lo del final es el departamento, no la ciudad */
  const partes = String(texto || '').split(/[,;/()\-\u2013\u2014]+/).map(x => x.trim()).filter(Boolean);
  if (partes.length > 1 && /^(caaguazu|paraguari)$/.test(norm(partes[partes.length - 1]))) {
    return ciudadDcamp(partes[0]);
  }

  const limpio = norm(texto).replace(/^ciudad de /, '').replace(/\bsta\b/g, 'santa').replace(RUIDO, ' ').replace(OTRAS, ' ').replace(/\s+/g, ' ').trim();
  if (!limpio) return null;
  const k = junto(limpio);
  if (Object.hasOwn(ALIAS_PROPIOS, k)) return ALIAS_PROPIOS[k];
  const crudo = norm(texto).replace(/^ciudad de /, '').replace(/\bsta\b/g, 'santa');
  const leida = leerComoDcamp(limpio);
  /* "San Ignacio Guazú" (Misiones): DCAMP toma "Guazú" suelto como Yguazu */
  if (leida === 'Yguazu' && !/\b(colonia )?[yi] ?gua[sz]u\b/.test(limpio)) return null;
  /* "Escobar Paraguarí": vale la primera */
  const sinDepto = limpio.replace(/ (caaguazu|paraguari)$/, '');
  if (sinDepto !== limpio && !SIN_COBERTURA.test(crudo)) return ciudadDcamp(sinDepto) || leida;
  /* "Vaquería Caaguazú": otra ciudad seguida del departamento */
  if (/^(Caaguazú|Paraguarí)$/.test(leida || '') && SIN_COBERTURA.test(crudo)) return null;
  return leida;
}

export function sinCiudad(texto) {
  const n = norm(texto);
  return !n || /^(seleccion|select|elegi|elige|elija|escog|choose|no especificada)/.test(n) || /^((tu|mi|su) )?ciudad$/.test(n);
}

/* 'dcamp' | 'dropi' | 'revisar' (no escribió la ciudad) */
export function destinoPedido(ciudad) {
  if (sinCiudad(ciudad)) return 'revisar';
  return ciudadDcamp(ciudad) ? 'dcamp' : 'dropi';
}

/* Ciudad que va al Sheet. DCAMP carga solo lo que reconoce: un teléfono mal
   escrito o un pedido repetido va sin ciudad para que quede frenado. */
export function ciudadParaSheet(ciudad, { telefonoMal = false, repetido = false } = {}) {
  if (telefonoMal) return 'REVISAR TELEFONO';
  if (repetido) return 'REVISAR REPETIDO';
  if (sinCiudad(ciudad)) return ciudad;
  const correcta = ciudadDcamp(ciudad);
  if (correcta === leerComoDcamp(ciudad)) return ciudad;
  return correcta || 'DROPI';
}
