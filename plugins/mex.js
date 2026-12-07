'use strict';

// #mex — palabras mexicanas con su equivalente peruano.
// Plugin para BotStickers (github.com/opgbl/BotStickers).
// Sin dependencias: solo texto, no usa red ni ffmpeg.
// Uso: #mex chale · #mex que onda · #mex lista
// Las equivalencias salen de las listas que Michael ya pidió el 19/11/2026
// (aguacate = palta, elote = choclo, etc.) más "chale" y "mormado".

const DICCIONARIO = [
  { mx: 'aguacate', pe: 'palta', ejemplo: 'Como aguacate es palta 🥑' },
  { mx: 'chale', pe: '¡asuuu! / ¡qué palta! / ¡nooo, qué mal!', ejemplo: 'Expresión de sorpresa o decepción: "¡Chale, se me cayó el celular!" = "¡Asuuu, se me cayó el celular!"' },
  { mx: 'mormado', pe: 'resfriado, con la nariz tapada', ejemplo: '"Estoy mormado" = "Estoy resfriado, con la nariz tapada"' },
  { mx: 'troca', pe: 'camioneta' },
  { mx: 'que onda', pe: 'qué fue / qué tal', ejemplo: '"¿Qué onda?" = "¿Qué fue?"' },
  { mx: 'guey', pe: 'pata / causa' },
  { mx: 'chido', pe: 'bacán / chévere' },
  { mx: 'neta', pe: 'en serio / la firme', ejemplo: '"¿Neta?" = "¿En serio? / ¿La firme?"' },
  { mx: 'no manches', pe: 'no fregues / no puede ser' },
  { mx: 'chamba', pe: 'chamba (esa la compartimos 😄)' },
  { mx: 'chamaco', pe: 'chibolo' },
  { mx: 'feria', pe: 'sencillo', ejemplo: '"¿Tienes feria?" = "¿Tienes sencillo?"' },
  { mx: 'popote', pe: 'sorbete / cañita' },
  { mx: 'camion', pe: 'micro / combi', ejemplo: 'En México el camión es el bus' },
  { mx: 'regadera', pe: 'ducha' },
  { mx: 'que tranza', pe: 'qué onda pe’' },
  { mx: 'orale pues', pe: 'ya pe’ / dale' },
  { mx: 'elote', pe: 'choclo' },
  { mx: 'ejote', pe: 'vainita' },
  { mx: 'jitomate', pe: 'tomate' },
  { mx: 'chile', pe: 'ají' },
  { mx: 'frijol', pe: 'frejol' },
  { mx: 'cacahuate', pe: 'maní' },
  { mx: 'palomitas', pe: 'canchita' },
  { mx: 'betabel', pe: 'beterraga' },
  { mx: 'chicharo', pe: 'arveja' },
  { mx: 'calabaza', pe: 'zapallo' },
  { mx: 'torta', pe: 'sánguche (parecido, pero con otro pan)' },
  { mx: 'refresco', pe: 'gaseosa' },
  { mx: 'alberca', pe: 'piscina' },
  { mx: 'banqueta', pe: 'vereda' },
  { mx: 'elevador', pe: 'ascensor' },
  { mx: 'playera', pe: 'polo' },
  { mx: 'chamarra', pe: 'casaca' },
  { mx: 'sueter', pe: 'chompa' },
  { mx: 'tenis', pe: 'zapatillas' },
  { mx: 'cobija', pe: 'frazada' },
  { mx: 'lana', pe: 'plata (dinero)' },
  { mx: 'me late', pe: 'me tinca / me gusta' },
  { mx: 'echale ganas', pe: 'ponle punche' },
  { mx: 'morro', pe: 'chibolo' },
  { mx: 'chavo', pe: 'chibolo' },
  { mx: 'compa', pe: 'causa' },
];

const norm = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[¿?¡!.,;:()"“”'’]/g, ' ')
  .replace(/\s+/g, ' ').trim();

const BY_KEY = new Map(DICCIONARIO.map((e) => [norm(e.mx), e]));

const handler = async (message, sock, reply, _isGroup, body) => {
  const arg = String(body || '').replace(/^#mex(?:icano)?\s*/i, '').trim();

  if (!arg || norm(arg) === 'lista') {
    const lista = DICCIONARIO.map((e) => `› *${e.mx}* = ${e.pe}`).join('\n');
    return reply(`*🇲🇽 → 🇵🇪 Palabras mexicanas*\n\n${lista}\n\n_Escribe #mex + la palabra, por ejemplo: #mex chale_`);
  }

  const hit = BY_KEY.get(norm(arg));
  if (!hit) {
    return reply(`*🤔 No la tengo*\n\n"${arg}" no está en mi lista todavía.\n\n_Escribe #mex lista para ver todas las que sé._`);
  }

  const ejemplo = hit.ejemplo ? `\n\n_${hit.ejemplo}_` : '';
  return reply(`*🇲🇽 ${hit.mx} = 🇵🇪 ${hit.pe}*${ejemplo}`);
};

module.exports = { command: '#mex', aliases: ['#mexicano', '#mx'], handler };
