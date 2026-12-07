'use strict';

// #fotoaudio — foto + audio = sticker FIJO con sonido.
// Plugin para BotStickers (github.com/opgbl/BotStickers).
//
// Uso (un solo mensaje):
//   1. Responde a una NOTA DE VOZ (o audio) con una FOTO que lleve
//      de pie "#fotoaudio"  →  la foto sale como sticker con ese audio.
//   2. Al revés también vale: responde a una FOTO con un archivo de
//      audio que lleve de pie "#fotoaudio".
//
// El audio se recorta a 10 segundos (lo que Michael quiere para sus
// stickers) y se pega con la misma vía que usa #sticker (utils/soundSticker),
// así que el sticker suena al tocarlo igual que los de video.
// Perfecto para las fotos de Jorge con una frase encima.
//
// Requiere ffmpeg (ya lo usa el bot) y node-webpmux (dependencia del
// bot, para el EXIF del paquete). Si el EXIF falla, el sticker sale
// igual, solo sin nombre de paquete.

const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { sendReaction, filepathTemp } = require('../utils/common');
const { execFfmpeg, FfmpegBusyError } = require('../utils/ffmpegQueue');
const ffmpegPath = require('../utils/ffmpegBin').resolveFfmpegPath();
const logger = require('../utils/logger');

const MAX_SEGUNDOS = 10; // el largo que Michael quiere en sus stickers
const PACK_NAME = 'Botstickers';
const USO = '*📸🎵 #fotoaudio*\n\n'
  + 'Junta una foto con un audio y sale un sticker fijo CON SONIDO.\n\n'
  + '› Responde a una *nota de voz* con una *foto* que lleve de pie:\n'
  + '  *#fotoaudio*\n'
  + '› O responde a una *foto* con un *audio* que lleve de pie:\n'
  + '  *#fotoaudio*\n\n'
  + '_El audio se recorta a 10 segundos._';

// ---- descarga de medios (con respaldo si cambia el wrapper) ----
let _downloadMediaMessage = null;
async function getDownloader() {
  if (_downloadMediaMessage) return _downloadMediaMessage;
  try {
    const utils = require('../utils/baileys');
    _downloadMediaMessage = utils.downloadMediaMessage || utils.downloadMedia || null;
  } catch {}
  if (!_downloadMediaMessage) {
    const baileys = await import('@whiskeysockets/baileys');
    _downloadMediaMessage = baileys.downloadMediaMessage;
  }
  return _downloadMediaMessage;
}

let _sendSoundSticker = null;
function getSendSoundSticker() {
  if (_sendSoundSticker) return _sendSoundSticker;
  const mod = require('../utils/soundSticker');
  _sendSoundSticker = mod.sendSoundSticker || mod.default || mod;
  return _sendSoundSticker;
}

// ---- lectura del mensaje citado ----
function unwrap(content) {
  let c = content;
  for (let i = 0; i < 4 && c; i++) {
    if (c.ephemeralMessage?.message) c = c.ephemeralMessage.message;
    else if (c.viewOnceMessage?.message) c = c.viewOnceMessage.message;
    else if (c.viewOnceMessageV2?.message) c = c.viewOnceMessageV2.message;
    else if (c.documentWithCaptionMessage?.message) c = c.documentWithCaptionMessage.message;
    else break;
  }
  return c || {};
}

function contextInfoOf(content) {
  const c = unwrap(content);
  for (const k of ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage', 'extendedTextMessage']) {
    if (c[k]?.contextInfo) return c[k].contextInfo;
  }
  return null;
}

function mediaKind(content) {
  const c = unwrap(content);
  if (c.imageMessage) return 'image';
  if (c.videoMessage) return 'video';
  if (c.audioMessage) return 'audio';
  if (c.documentMessage) {
    const mt = String(c.documentMessage.mimetype || '');
    if (mt.startsWith('audio/')) return 'audio';
    if (mt.startsWith('image/')) return 'image';
    return 'document';
  }
  if (c.stickerMessage) return 'sticker';
  return null;
}

function fakeMsg(mediaContent, chatJid, stanzaId, participant) {
  return {
    key: { remoteJid: chatJid, id: stanzaId || `fotoaudio-${Date.now()}`, fromMe: false, participant: participant || undefined },
    message: mediaContent,
  };
}

// ---- ffmpeg ----
function ffmpegRun(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFfmpeg(ffmpegPath, args, { timeout: timeoutMs || 60000 }, (err, _out, stderr) => {
      if (err) {
        if (err instanceof FfmpegBusyError) return reject(err);
        return reject(new Error(`${err.message} ${String(stderr || '').trim().split('\n').slice(-2).join(' | ')}`));
      }
      resolve();
    });
  });
}

function runBin(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs || 30000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`${err.message} ${String(stderr || '').trim().split('\n').slice(-2).join(' | ')}`));
      resolve(String(stdout || ''));
    });
  });
}

// Foto → WebP 512x512 estático. Escalera corta: si pesa más de 280 KB,
// baja calidad y tamaño (mismo objetivo que #s para estáticos).
async function fotoASticker(entrada, salida) {
  const pasos = [
    { size: 512, q: 80 },
    { size: 512, q: 60 },
    { size: 384, q: 60 },
  ];
  for (const p of pasos) {
    const vf = `scale=${p.size}:${p.size}:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p`;
    await ffmpegRun(['-y', '-i', entrada, '-frames:v', '1', '-vcodec', 'libwebp', '-vf', vf, '-loop', '0', '-an', '-quality', String(p.q), '-compression_level', '6', salida]);
    if (fs.statSync(salida).size <= 280 * 1024) break;
  }
  return fs.readFileSync(salida);
}

// Audio → Ogg Opus mono 48 kHz, recortado a MAX_SEGUNDOS.
// Misma receta que #sticker (utils de BotStickers): 48 kbps, sin metadatos.
async function audioAOgg(entrada, salida) {
  await ffmpegRun([
    '-y', '-i', entrada, '-vn',
    '-af', 'aresample=48000:async=1:first_pts=0',
    '-t', String(MAX_SEGUNDOS),
    '-c:a', 'libopus', '-b:a', '48k', '-ac', '1', '-ar', '48000',
    '-application', 'audio', '-map_metadata', '-1', salida,
  ]);
  const buf = fs.readFileSync(salida);
  if (buf.length <= 1024) throw new Error('audio demasiado corto o vacío');
  return buf;
}

async function duracionOgg(rutaOgg) {
  try {
    const out = await runBin('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', rutaOgg]);
    const d = Number(String(out).trim());
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
}

// Waveform de 32 barras como lo calcula #sticker: decodifica a PCM 8 kHz
// mono y toma el pico de cada tramo, normalizado a 0–99.
async function audioWaveform(rutaOgg) {
  const pcm = filepathTemp('fotoaudio_pcm', '.pcm');
  try {
    await ffmpegRun(['-y', '-i', rutaOgg, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-c:a', 'pcm_s16le', pcm]);
    const data = fs.readFileSync(pcm);
    const muestras = Math.floor(data.length / 2);
    if (muestras < 32) return Buffer.alloc(32, 50);
    const porBarra = Math.floor(muestras / 32);
    const barras = Buffer.alloc(32);
    for (let i = 0; i < 32; i++) {
      let pico = 0;
      const ini = i * porBarra;
      const fin = i === 31 ? muestras : ini + porBarra;
      for (let j = ini; j < fin; j++) {
        const v = Math.abs(data.readInt16LE(j * 2));
        if (v > pico) pico = v;
      }
      barras[i] = Math.min(99, Math.round((pico / 32768) * 99));
    }
    return barras;
  } finally {
    try { fs.unlinkSync(pcm); } catch {}
  }
}

// EXIF de paquete (mismo formato que #s): cabecera TIFF + JSON.
// Si node-webpmux no está o falla, se devuelve el WebP tal cual.
function conExif(webpBuf) {
  try {
    const { Image } = require('node-webpmux');
    const json = JSON.stringify({
      'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
      'sticker-pack-name': PACK_NAME,
      'sticker-pack-publisher': PACK_NAME,
      emojis: ['🎵'],
    });
    const exif = Buffer.alloc(22);
    exif.write('II', 0);
    exif.writeUInt16LE(0x2A, 2);
    exif.writeUInt32LE(8, 4);
    exif.writeUInt16LE(1, 8);
    exif.writeUInt16LE(0x5741, 10);
    exif.writeUInt16LE(7, 12);
    exif.writeUInt32LE(Buffer.byteLength(json), 14);
    exif.writeUInt32LE(22, 18);
    const img = new Image();
    return img.load(webpBuf).then(() => {
      img.exif = Buffer.concat([exif, Buffer.from(json)]);
      return img.save(null);
    });
  } catch {
    return Promise.resolve(webpBuf);
  }
}

const handler = async (message, sock, reply, _isGroup, _body) => {
  const chat = message.key.remoteJid;
  const contenido = unwrap(message.message || {});
  const citadoRaw = contextInfoOf(message.message || {})?.quotedMessage;
  const citado = citadoRaw ? unwrap(citadoRaw) : null;

  const tipoDirecto = mediaKind(message.message || {});
  const tipoCitado = citado ? mediaKind(citadoRaw) : null;

  // La foto puede venir en el mensaje o en el citado; el audio igual.
  const fotoEsDirecta = tipoDirecto === 'image';
  const fotoEsCitada = tipoCitado === 'image';
  const audioEsDirecto = tipoDirecto === 'audio';
  const audioEsCitado = tipoCitado === 'audio';

  if ((tipoDirecto === 'video' || tipoCitado === 'video') && !fotoEsDirecta && !fotoEsCitada) {
    return reply('*🎬 Eso es un video*\n\nPara un video con sonido usa *#sticker* respondiendo al video.\n#fotoaudio es para foto + audio.');
  }
  if (!fotoEsDirecta && !fotoEsCitada) return reply(USO);
  if (!audioEsDirecto && !audioEsCitado) {
    return reply('*🔇 Falta el audio*\n\nResponde a una *nota de voz* con una foto que lleve de pie *#fotoaudio*.\n\n_Sin audio no hay sticker con sonido: para la foto sola usa #s._');
  }

  const ctxInfo = contextInfoOf(message.message || {});
  const fotoMsg = fotoEsDirecta
    ? message
    : fakeMsg(citadoRaw, chat, ctxInfo?.stanzaId, ctxInfo?.participant);
  const audioMsg = audioEsDirecto
    ? message
    : fakeMsg(citadoRaw, chat, ctxInfo?.stanzaId, ctxInfo?.participant);

  await sendReaction(sock, message, '⏳');
  const tmp = [];
  try {
    const downloadMediaMessage = await getDownloader();
    const [fotoBuf, audioBuf] = await Promise.all([
      downloadMediaMessage(fotoMsg, 'buffer'),
      downloadMediaMessage(audioMsg, 'buffer'),
    ]);
    if (!fotoBuf?.length || !audioBuf?.length) throw new Error('no se pudo descargar la foto o el audio');

    const fotoIn = filepathTemp('fotoaudio_foto', '.jpg');
    const audioIn = filepathTemp('fotoaudio_audio', '.bin');
    const webpOut = filepathTemp('fotoaudio_webp', '.webp');
    const oggOut = filepathTemp('fotoaudio_ogg', '.ogg');
    tmp.push(fotoIn, audioIn, webpOut, oggOut);
    fs.writeFileSync(fotoIn, fotoBuf);
    fs.writeFileSync(audioIn, audioBuf);

    const [stickerSinExif, audioOgg] = await Promise.all([
      fotoASticker(fotoIn, webpOut),
      audioAOgg(audioIn, oggOut),
    ]);
    const dur = await duracionOgg(oggOut);
    if (dur !== null && dur < 0.3) throw new Error('audio demasiado corto');
    const seconds = Math.max(1, Math.round(dur ?? MAX_SEGUNDOS));
    const waveform = await audioWaveform(oggOut);
    const sticker = await conExif(stickerSinExif);

    const sendSoundSticker = getSendSoundSticker();
    await sendSoundSticker(sock, chat, { sticker, audio: audioOgg, seconds, waveform }, { quoted: message });
    await sendReaction(sock, message, '✅');
  } catch (err) {
    if (err instanceof FfmpegBusyError) return sendReaction(sock, message, '🕐');
    logger.error(`Error en #fotoaudio: ${err.message}`);
    await sendReaction(sock, message, '❌');
    reply('*❌ No pude crear el sticker con sonido*\n\nRevisa que la foto y el audio se hayan enviado bien y repite:\nresponde a la nota de voz con una foto con pie *#fotoaudio*.');
  } finally {
    for (const p of tmp) {
      try { fs.unlinkSync(p); } catch {}
    }
  }
};

module.exports = { command: '#fotoaudio', aliases: ['#foto_audio', '#fotovoz'], handler };
