'use strict';

// #dolar — convierte dólares a soles (y soles a dólares) con el tipo de
// cambio del día. Plugin para BotStickers (github.com/opgbl/BotStickers).
// Usa la API gratuita sin clave de exchangerate-api.com (open.er-api.com).
// Requiere Node >= 20 (fetch global). Sin dependencias nuevas.
// Uso: #dolar 2500 · #dolar 100 soles · #dolar s/ 100

const logger = require('../utils/logger');

const API_URL = 'https://open.er-api.com/v6/latest/USD';
const CACHE_MS = 60 * 60 * 1000; // 1 hora
let cache = null; // { rate, updatedUtc, fetchedAt }

function parseMonto(text) {
  const m = String(text || '').match(/[\d.,]+/);
  if (!m) return null;
  let s = m[0];
  // "2,500" -> miles; "2500,50" -> decimal con coma; "2,500.75" -> miles + decimal
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) {
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length !== 3 ? `${parts[0]}.${parts[1]}` : parts.join('');
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fmt(n, dec = 2) {
  return n.toLocaleString('es-PE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

async function getRate() {
  if (cache && Date.now() - cache.fetchedAt < CACHE_MS) return cache;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(API_URL, { signal: ctrl.signal, headers: { 'User-Agent': 'BotStickers-dolar/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const rate = Number(data?.rates?.PEN);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('sin tipo de cambio PEN');
    cache = { rate, updatedUtc: data.time_last_update_utc || '', fetchedAt: Date.now() };
    return cache;
  } finally {
    clearTimeout(timer);
  }
}

const handler = async (message, sock, reply, _isGroup, body) => {
  const arg = String(body || '').replace(/^#(?:dolar|dollar|usd)\s*/i, '').trim();
  const monto = parseMonto(arg);
  if (!monto) {
    return reply('*💵 Dólar a soles*\n\nEscribe el monto, por ejemplo:\n› *#dolar 2500* → dólares a soles\n› *#dolar 100 soles* → soles a dólares');
  }
  if (monto > 100000000) return reply('*💵 Monto muy grande*\n\nEscribe un monto menor a 100 millones.');

  const aSoles = /sol|s\//i.test(arg);
  let rate;
  try {
    ({ rate } = await getRate());
  } catch (err) {
    logger.error(`Error en #dolar: ${err.message}`);
    return reply('*❌ Sin tipo de cambio*\n\nNo pude consultar el tipo de cambio ahora. Inténtalo en un momento.');
  }

  const fecha = cache.updatedUtc ? `\n› Actualizado: ${cache.updatedUtc}` : '';
  if (aSoles) {
    const usd = monto / rate;
    return reply(`*💵 Soles a dólares*\n\n› S/ ${fmt(monto)} = *US$ ${fmt(usd)}*\n› Tipo de cambio: S/ ${rate.toFixed(4)} por US$ 1${fecha}\n\n_Fuente: exchangerate-api.com_`);
  }
  const pen = monto * rate;
  return reply(`*💵 Dólares a soles*\n\n› US$ ${fmt(monto)} = *S/ ${fmt(pen)}*\n› Tipo de cambio: S/ ${rate.toFixed(4)} por US$ 1${fecha}\n\n_Fuente: exchangerate-api.com_`);
};

module.exports = { command: '#dolar', aliases: ['#dollar', '#usd'], handler };
