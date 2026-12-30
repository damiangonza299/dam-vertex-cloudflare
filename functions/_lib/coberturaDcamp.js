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
  fndodelamora: 'Fernando de la Mora', marianoralonso: 'Mariano Roque Alonso', pfranco: 'Presidente Franco', jasaldivar: 'J. Augusto Saldívar', juanlmallorquin: 'Juan León Mallorquín', franco: 'Presidente Franco', assuncao: 'Asunción', fernando: 'Fernando de la Mora',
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
const OTRAS = /\b(santa ?rosa( del? (misiones|aguaray|agua y|monday|mbutuy))?|saltos?( del? guaira)?|alto vera|villa oliva|guazu cua|mbocayaty del yhaguy|(raul )?arsenio oviedo|(jose )?leandro oviedo|nueva asuncion)\b/g;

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

/* Ciudades de Paraguay donde DCAMP no entrega (van por Dropi) */
const NO_CUBIERTAS = [
  'Domingo Martínez de Irala', 'Iruña', "Juan E. O'Leary", 'Los Cedrales', 'Mbaracayú', 'Minga Porã',
  'Naranjal', 'San Cristóbal', 'Santa Fe del Paraná', 'Santa Rosa del Monday', 'Tavapy', 'Ñacunday', 'Carayaó',
  'Dr. Cecilio Báez', 'Dr. Eulogio Estigarribia', 'Dr. Juan Manuel Frutos', 'Félix Pérez Cardozo',
  'José Domingo Ocampos', 'La Pastora', 'Mbutuy', 'Nueva Londres', 'R.I. 3 Corrales', 'Raúl Arsenio Oviedo',
  'San Joaquín', 'San José de los Arroyos', 'Santa Rosa del Mbutuy', 'Simón Bolívar', 'Tembiaporã', 'Vaquería',
  'Yhú', 'Yataity del Norte', 'Arroyos y Esteros', 'Isla Pucú', 'Juan de Mena', 'Mbocayaty del Yhaguy',
  'Nueva Colombia', 'Primero de Marzo', 'San José Obrero', 'Acahay', 'Caapucú', 'La Colmena', 'Mbuyapey',
  'Quiindy', 'Quyquyhó', 'San Roque González de Santa Cruz', 'Tebicuarymí', 'Ybycuí', 'Ñumi', 'Borja',
  'Colonia Independencia', 'Dr. Bottrell', 'General Eugenio A. Garay', 'Iturbe', 'Pedro P. Peña',
  'San Salvador', 'Tebicuary', 'Yataity', 'Alto Verá', 'Bella Vista Sur', 'Capitán Meza', 'Capitán Miranda',
  'Carlos Antonio López', 'Carmen del Paraná', 'Coronel Bogado', 'Edelira', 'Fram', 'General Artigas',
  'General Delgado', 'Hohenau', 'Itapúa Poty', 'Jesús', 'José Leandro Oviedo', 'Kolonia Volendam', 'La Paz',
  'Mayor Otaño', 'Natalio', 'Nueva Alborada', 'Obligado', 'Pirapó', 'San Cosme y Damián',
  'San Pedro del Paraná', 'Santa María de Fe', 'Tomás Romero Pereira', 'Trinidad', 'Yatytay', 'Ayolas',
  'San Ignacio', 'San Juan Bautista', 'San Miguel', 'San Patricio', 'Santa María', 'Santa Rosa', 'Santiago',
  'Villa Florida', 'Yabebyry', 'Abaí', 'Buena Vista', 'Caazapá', 'Dr. Moisés Bertoni', 'Fulgencio Yegros',
  'Gral. Higinio Morínigo', 'Maciel', 'San Juan Nepomuceno', 'Tavaí', 'Yuty', '3 de Mayo', 'Alberdi',
  'Cerrito', 'Desmochados', 'General José Eduvigis Díaz', 'Guazú Cuá', 'Humaitá', 'Isla Umbú', 'Laureles',
  'Mayor Martínez', 'Paso de Patria', 'Pilar', 'San Juan Bautista del Ñeembucú', 'Tacuaras', 'Villa Franca',
  'Villa Oliva', 'Villalbín', 'Bella Vista Norte', 'Capitán Bado', 'Pedro Juan Caballero', 'Zanja Pytã',
  'Azotey', 'Belén', 'Concepción', 'Horqueta', 'Loreto', 'Paso Barreto', 'San Alfredo', 'San Carlos del Apa',
  'San Lázaro', 'Sargento José Félix López', 'Yby Yaú', 'Antequera', 'Capiibary', 'Choré',
  'General Elizardo Aquino', 'Guayaibí', 'Itacurubí del Rosario', 'Lima', 'Nueva Germania', 'Río Verde',
  'San Estanislao', 'San Pedro del Ycuamandyyú', 'San Pablo', 'Santa Rosa del Aguaray', 'Tacuatí', 'Unión',
  'Villa del Rosario', 'Yrybucuá', 'Yvyrarovana', 'Corpus Christi', 'Curuguaty', 'Itanará', 'Katueté',
  'La Paloma', 'Nueva Esperanza', 'Salto del Guairá', 'Villa Ygatimí', 'Ypejhú', 'Yby Pytã', 'Yby Pororô',
  'Yvypytã', 'Nanawa', 'Puerto Pinasco', 'Bahía Negra', 'Carmelo Peralta', 'Fuerte Olimpo', 'Puerto Casado',
  'Doctor Pedro P. Peña', 'Filadelfia', 'Loma Plata', 'Mariscal José Félix Estigarribia', 'San Ignacio Guazú',
  'Itakyry', 'Vallemí', 'Santaní', 'Campo 9', 'Juan Eulogio Estigarribia', 'Guajayvi', 'Neuland',
  'Colonia Menno', 'María Auxiliadora', 'San Rafael del Paraná', 'San Vicente Pancholo', 'Liberación',
  'Francisco Caballero Álvarez', 'Puente Kyjha', 'Pedro Juan', 'Saltos', 'San Juan Misiones', 'Independencia', 'Corpus Cristi', 'Juan Emilio Oleary', 'Francisco Álvarez',
  'PJ Caballero', 'PJC', 'Paso Yobai',
  'Emiliano R. Fernández', 'Melgarejo', 'Bella Vista', 'San Pedro', 'San José', 'Saltos del Guairá',
  'Itacurubí', 'Cruce Liberación', 'San José del Rosario', 'Laurel', 'Raúl Peña', 'Tres de Febrero',
  'Mariscal Estigarribia', 'Mariscal López', 'Santa Rosa Misiones', 'Doctor J. E. Estigarribia',
  'Cap. Miranda', 'Cnel. Bogado',
].map(ciudad => ({ ciudad, n: norm(ciudad), k: junto(ciudad) }));

/* Barrios y compañías que la gente pone en lugar de la ciudad. Solo los que no
   se repiten en otra ciudad. */
const BARRIOS = {
  'cerro leon': 'Pirayú',
  sajonia: 'Asunción', 'barrios? obrero': 'Asunción', 'loma pyta': 'Asunción', 'ze[bv]allos cue': 'Asunción',
  'villa morra': 'Asunción', 'villa aurelia': 'Asunción', carmelitas: 'Asunción', 'ycua sati': 'Asunción',
  tacumbu: 'Asunción', 'piquete cue': 'Limpio', 'monday minga': 'Minga Guazu',
};
const BARRIOS_RE = Object.keys(BARRIOS).map(b => [new RegExp('\\b' + b + '\\b'), BARRIOS[b]]);

function noCubierta(texto) {
  const t = norm(texto).replace(/^(ciudad|distrito) de /, '').replace(/\bsta\b/g, 'santa').replace(/\bcnel\b/g, 'coronel').replace(/\bcap\b/g, 'capitan');
  const k = junto(t);
  let mejor = null;
  for (const c of NO_CUBIERTAS) {
    if ((' ' + t + ' ').includes(' ' + c.n + ' ') || k === c.k || (c.k.length >= 6 && k.startsWith(c.k))) {
      if (!mejor || c.k.length > mejor.k.length) mejor = c;
    }
  }
  if (mejor) return mejor.ciudad;
  const primero = junto(t.replace(/ (alto parana|itapua|misiones|canindeyu|caaguazu|caazapa|guaira|san pedro|concepcion|amambay|paraguay)$/, ''));
  for (const c of NO_CUBIERTAS) {
    if (c.k.length >= 6 && primero[0] === c.k[0] && distancia(primero, c.k) <= (c.k.length < 10 ? 1 : 2)) return c.ciudad;
  }
  return null;
}

/* La ciudad dentro de la dirección: una sola, escrita entera, y al final o entre
   comas. "Caaguazú casi Lambaré" son calles, no una ciudad. */
function ciudadEnDireccion(direccion) {
  const tramos = String(direccion || '').split(/\s\u2014\s/)[0].split(/[,;()]+/).map(norm).filter(Boolean);
  const halladas = new Set();
  tramos.forEach(t => {
    for (const { ciudad } of LISTA) {
      const c = norm(ciudad);
      if (t === c || t === 'ciudad de ' + c) { halladas.add(ciudad); continue; }
      if (!t.endsWith(' ' + c)) continue;
      const antes = t.slice(0, -c.length - 1).trim();
      if (/(^|\s)(calle|avda|av|avenida|casi|c|y|e|esq|esquina|entre|ruta|barrio|pasaje|km|a|de|del|la|hasta|frente)$/.test(antes)) continue;
      if (/\d$/.test(antes) || tramos.length > 1) halladas.add(ciudad);
    }
  });
  const lista = [...halladas].filter(a => ![...halladas].some(b => b !== a && norm(b).endsWith(' ' + norm(a))));
  return lista.length === 1 ? lista[0] : null;
}

/* Un pedido cargado en DCAMP no se puede borrar: solo pasa si no hay otra lectura.
   Nombre entero dentro del texto, sin otra ciudad al lado, o el texto completo
   parecido al nombre. Una palabra suelta parecida no alcanza. */
function esSegura(texto, ciudad) {
  const t = norm(texto).replace(/\bcaraguatay\b/, 'karaguatay').replace(RUIDO, ' ').replace(/\b(ciudad|distrito) de /, ' ').replace(/\bsta\b/g, 'santa')
    .replace(/ (itapua|central|cordillera|guaira|caaguazu|paraguari|presidente hayes)$/, m => (norm(ciudad).endsWith(m.trim()) ? m : ''))
    .replace(/\s+/g, ' ').trim();
  const entera = c => new RegExp('(^| )' + c + '( |$)').exec(t);
  const largo = norm(ciudad), pos = entera(largo);
  if (pos) {
    const resto = t.replace(largo, ' ');
    const otra = LISTA.some(c => c.ciudad !== ciudad && c.k.length >= 3
      && new RegExp('(^| )' + norm(c.ciudad) + '( |$)').test(resto));
    const fuera = NO_CUBIERTAS.some(c => { const m = entera(c.n); return m && m.index < pos.index; });
    return !otra && !fuera;
  }
  const k = junto(t).replace(/^ciudad(?!deleste|este)/, '').replace(/\d+$/, ''), kc = junto(ciudad);
  if (k === kc || Object.hasOwn(ALIAS, k) || Object.hasOwn(ALIAS_PROPIOS, k)) return true;
  const l = junto(t.split(' ').map(p => ABREV[p] || p).join(' '));
  const max = kc.length <= 4 ? 0 : kc.length <= 6 ? 1 : 2;
  const cerca = x => distancia(x, kc) <= max;
  if (!cerca(k) && !cerca(l)) return false;
  /* y que no se parezca igual a otra ciudad, cubierta o no */
  const d = Math.min(distancia(k, kc), distancia(l, kc));
  return ![...LISTA, ...NO_CUBIERTAS].some(c => c.ciudad !== ciudad && c.k !== kc && c.k.length > 3
    && Math.min(distancia(k, c.k), distancia(l, c.k)) <= d);
}

/* Decide por dónde se entrega y el nombre correcto de la ciudad.
   Si hay duda no adivina: 'revisar'. */
export function resolverCiudad(ciudad, direccion) {
  const porDireccion = () => {
    const c = ciudadEnDireccion(direccion);
    return c ? { destino: 'dcamp', ciudad: c, por: 'direccion' } : { destino: 'revisar', ciudad: null, por: null };
  };
  if (sinCiudad(ciudad)) return porDireccion();
  /* Puso la calle en el lugar de la ciudad */
  if (/^(calle|avda|av|avenida) /.test(norm(ciudad))) return porDireccion();
  const directa = ciudadDcamp(ciudad);
  if (directa && !esSegura(ciudad, directa)) return { destino: 'revisar', ciudad: null, por: null };
  if (directa) return { destino: 'dcamp', ciudad: directa, por: 'ciudad' };
  const fuera = noCubierta(ciudad);
  if (fuera) return { destino: 'dropi', ciudad: fuera, por: 'ciudad' };
  const t = norm(ciudad);
  const barrio = BARRIOS_RE.find(([re]) => re.test(t));
  if (barrio) return { destino: 'dcamp', ciudad: barrio[1], por: 'barrio' };
  return porDireccion();
}

/* 'dcamp' | 'dropi' | 'revisar' (no se sabe qué ciudad es) */
export function destinoPedido(ciudad, direccion) {
  return resolverCiudad(ciudad, direccion).destino;
}

/* Ciudad que va al Sheet. Si DCAMP entrega, con el nombre que usa DCAMP, que carga
   solo lo que reconoce: lo dudoso, un teléfono mal o un repetido va sin ciudad y queda frenado. */
export function ciudadParaSheet(ciudad, { telefonoMal = false, repetido = false, direccion = '' } = {}) {
  if (telefonoMal) return 'REVISAR TELEFONO';
  if (repetido) return 'REVISAR REPETIDO';
  const r = resolverCiudad(ciudad, direccion);
  if (r.destino === 'dcamp') return r.ciudad;
  if (r.destino === 'revisar') return 'REVISAR CIUDAD';
  return leerComoDcamp(ciudad) ? 'DROPI' : ciudad;
}

/* Mismo nombre salvo acentos y mayúsculas */
export const mismaCiudad = (a, b) => norm(a) === norm(b);
