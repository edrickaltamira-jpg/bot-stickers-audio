'use strict';

// #yape — nota de voz estilo Yape: "Recibiste un pago de <nombre> por
// <monto en letras>". Plugin para BotStickers (github.com/opgbl/BotStickers).
// Uso: #yape · #yape Jorge 50 · #yape Jorge Tipiani 229.20 · #yape Maria S/ 100
// Sin argumentos usa el ejemplo que Michael ya aprobó: Jorge Tipiani, S/ 50.
//
// Voz: Google Translate TTS (sin clave). Verificado el 05/12/2026: los
// pedidos de más de ~40 caracteres devuelven 403, así que la frase se
// parte en trozos de 38 caracteres como máximo y se unen con ffmpeg.
// El audio final es opus ogg mono 48 kHz, formato de nota de voz.
// Requiere ffmpeg (ya lo usa el bot para los stickers).

const fs = require('fs');
const { sendReaction, filepathTemp } = require('../utils/common');
const { execFfmpeg, FfmpegBusyError } = require('../utils/ffmpegQueue');
const ffmpegPath = require('../utils/ffmpegBin').resolveFfmpegPath();
const logger = require('../utils/logger');

const TTS_URL = 'https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=es&client=gtx';
const MAX_CHUNK = 38; // más largo -> HTTP 403 (verificado)
const CHUNK_DELAY_MS = 2000; // pausa entre trozos para no saturar el TTS

// ---- números a letras (masculino, para soles) ----
const UNIDADES = ['', 'un', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
const ESPECIALES = ['diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve'];
const DECENAS = ['', '', 'veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function decenasLetras(n) {
  if (n === 0) return '';
  if (n < 10) return UNIDADES[n];
  if (n < 20) return ESPECIALES[n - 10];
  if (n < 30) return n === 20 ? 'veinte' : `veinti${n === 21 ? 'un' : UNIDADES[n - 20]}`;
  const d = Math.floor(n / 10);
  const u = n % 10;
  return u === 0 ? DECENAS[d] : `${DECENAS[d]} y ${u === 1 ? 'un' : UNIDADES[u]}`;
}

function centenasLetras(n) {
  if (n === 0) return '';
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const base = c === 0 ? '' : CENTENAS[c];
  const dec = decenasLetras(resto);
  return [base, dec].filter(Boolean).join(' ');
}

function numeroEnLetras(n) {
  if (n === 0) return 'cero';
  const miles = Math.floor(n / 1000);
  const resto = n % 1000;
  const milesTxt = miles === 0 ? '' : miles === 1 ? 'mil' : `${centenasLetras(miles)} mil`;
  return [milesTxt, centenasLetras(resto)].filter(Boolean).join(' ');
}

function montoEnLetras(amount) {
  const soles = Math.floor(amount);
  const centimos = Math.round((amount - soles) * 100);
  const solesTxt = soles === 0 ? '' : soles === 1 ? 'un sol' : `${numeroEnLetras(soles)} soles`;
  const centTxt = centimos === 0 ? '' : centimos === 1 ? 'un centimo' : `${numeroEnLetras(centimos)} centimos`;
  if (!solesTxt) return centTxt;
  if (!centTxt) return solesTxt;
  return `${solesTxt} con ${centTxt}`;
}

// ---- TTS por trozos ----
function partirEnTrozos(frase) {
  const trozos = [];
  let actual = '';
  for (const palabra of frase.split(/\s+/)) {
    const candidato = actual ? `${actual} ${palabra}` : palabra;
    if (candidato.length <= MAX_CHUNK) actual = candidato;
    else {
      if (actual) trozos.push(actual);
      actual = palabra;
    }
  }
  if (actual) trozos.push(actual);
  return trozos;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ttsChunk(texto) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const url = `${TTS_URL}&q=${encodeURIComponent(texto)}`;
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500) throw new Error('TTS vacío');
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

function ffmpegRun(args) {
  return new Promise((resolve, reject) => {
    execFfmpeg(ffmpegPath, args, { timeout: 60000 }, (err, _out, stderr) => {
      if (err) {
        if (err instanceof FfmpegBusyError) return reject(err);
        return reject(new Error(`${err.message} ${String(stderr || '').trim().split('\n').slice(-2).join(' | ')}`));
      }
      resolve();
    });
  });
}

function titulo(texto) {
  return texto.toLowerCase().split(/\s+/).map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

function parseArgs(body) {
  const raw = String(body || '').replace(/^#yape\s*/i, '').trim();
  let nombre = 'Jorge Tipiani';
  let monto = 50;
  if (!raw) return { nombre, monto };
  const sinSoles = raw.replace(/soles?/gi, '').replace(/S\/\s*/g, '').trim();
  const mNum = sinSoles.match(/([\d]+(?:[.,]\d{1,2})?)\s*$/);
  if (mNum) {
    const numTxt = mNum[1].replace(',', '.');
    const n = Number(numTxt);
    if (Number.isFinite(n) && n > 0) monto = n;
    const resto = sinSoles.slice(0, mNum.index).replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
    if (resto) nombre = resto;
  } else {
    nombre = sinSoles.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim() || nombre;
  }
  nombre = titulo(nombre).slice(0, 40);
  return { nombre, monto };
}

const handler = async (message, sock, reply, _isGroup, body) => {
  const chat = message.key.remoteJid;
  const { nombre, monto } = parseArgs(body);
  if (!Number.isFinite(monto) || monto <= 0 || monto > 999999.99) {
    return reply('*💸 Yape*\n\nMonto no válido. Prueba por ejemplo:\n› *#yape Jorge 50*\n› *#yape Jorge Tipiani 229.20*');
  }

  const frase = `Recibiste un pago de ${nombre} por ${montoEnLetras(monto)}`;
  await sendReaction(sock, message, '⏳');

  const mp3s = [];
  const lista = filepathTemp('yape_list', '.txt');
  const salida = filepathTemp('yape_out', '.ogg');
  try {
    const trozos = partirEnTrozos(frase);
    for (let i = 0; i < trozos.length; i++) {
      if (i > 0) await sleep(CHUNK_DELAY_MS);
      const buf = await ttsChunk(trozos[i]);
      const f = filepathTemp(`yape_${i}`, '.mp3');
      fs.writeFileSync(f, buf);
      mp3s.push(f);
    }
    fs.writeFileSync(lista, mp3s.map((f) => `file '${f}'`).join('\n'));
    await ffmpegRun([
      '-y', '-f', 'concat', '-safe', '0', '-i', lista,
      '-vn', '-c:a', 'libopus', '-b:a', '48k', '-ac', '1', '-ar', '48000', salida,
    ]);
    const audio = fs.readFileSync(salida);
    if (audio.length < 1000) throw new Error('audio vacío');
    await sock.sendMessage(chat, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: message });
    await sendReaction(sock, message, '✅');
  } catch (err) {
    if (err instanceof FfmpegBusyError) return sendReaction(sock, message, '🕐');
    logger.error(`Error en #yape: ${err.message}`);
    await sendReaction(sock, message, '❌');
    reply('*❌ No pude generar la voz*\n\nInténtalo de nuevo en un momento.');
  } finally {
    for (const p of [...mp3s, lista, salida]) {
      try { fs.unlinkSync(p); } catch {}
    }
  }
};

module.exports = { command: '#yape', aliases: [], handler };
