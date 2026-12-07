'use strict';

// Plugin nuevo para BotStickers: #audio
// Responde a un sticker CON SONIDO y el bot devuelve su audio como
// archivo MP3 descargable, listo para ponerlo en un video (CapCut, etc.).

const fs = require('fs');
const { execFile } = require('child_process');
const { unwrapMessage, sendReaction, filepathTemp } = require('../utils/common');
const { downloadContentFromMessage } = require('../utils/baileys');
const { findSoundStickerAudio } = require('../utils/soundSticker');
const { resolveFfmpegPath } = require('../utils/ffmpegBin');
const logger = require('../utils/logger');

const ffmpegPath = resolveFfmpegPath();

const USAGE = [
  '',
  '╭─「 *AUDIO DE UN STICKER O VIDEO* 」',
  '╰─ _Extrae el sonido como MP3_',
  '',
  'Responde con *#audio* a:',
  '',
  '› Un *sticker con sonido* → te devuelvo su audio.',
  '› Un *video* → te devuelvo el audio del video.',
  '',
  'El MP3 queda listo para descargarlo y ponerlo en otro video.',
  '',
].join('\n');

// Búsqueda recursiva: encuentra el audioMessage de un sticker con sonido
// a cualquier profundidad (venga envuelto como audioStickerMessage,
// stickerMessage, ephemeral, etc.).
function findAudioDeep(node, depth) {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (node.audioMessage && typeof node.audioMessage === 'object') return node.audioMessage;
  for (const v of Object.values(node)) {
    const found = findAudioDeep(v, depth + 1);
    if (found) return found;
  }
  return null;
}

function getSourceAudio(message) {
  const m = unwrapMessage(message.message);
  if (!m) return null;
  const own = findAudioDeep(m, 0);
  if (own) return own;
  for (const v of Object.values(m)) {
    const ctx = v && v.contextInfo;
    if (!ctx) continue;
    // 1) La cita a veces trae el audio anidado.
    if (ctx.quotedMessage) {
      const a = findAudioDeep(ctx.quotedMessage, 0);
      if (a) return a;
    }
    // 2) La vía confiable: el bot recuerda el audio de cada sticker con
    //    sonido que llega (utils/soundSticker, findSoundStickerAudio).
    if (ctx.stanzaId) {
      const remembered = findSoundStickerAudio(ctx.stanzaId);
      if (remembered) return remembered;
    }
  }
  return null;
}

// Árbol de claves (sin valores) para diagnóstico en la consola.
function keyTree(node, prefix, depth, out) {
  if (!node || typeof node !== 'object' || depth > 6) return;
  for (const k of Object.keys(node)) {
    out.push(prefix + k);
    keyTree(node[k], prefix + k + '.', depth + 1, out);
  }
}

function debugQuoted(message) {
  try {
    const m = unwrapMessage(message.message);
    if (!m) return;
    for (const v of Object.values(m)) {
      const q = v && v.contextInfo && v.contextInfo.quotedMessage;
      if (q) {
        const lines = [];
        keyTree(q, '', 0, lines);
        logger.info('[#audio][debug] Estructura del sticker citado:\n' + lines.join('\n'));
      }
    }
  } catch {}
}

async function downloadAudio(media, outPath) {
  const result = await downloadContentFromMessage(media, 'audio');
  if (Buffer.isBuffer(result)) {
    fs.writeFileSync(outPath, result);
    return;
  }
  const chunks = [];
  for await (const chunk of result) chunks.push(chunk);
  fs.writeFileSync(outPath, Buffer.concat(chunks));
}

// Si lo citado es un VIDEO, devuelve { media, type } para bajarlo y
// extraerle la pista de audio con ffmpeg.
function getSourceVideo(message) {
  const m = unwrapMessage(message.message);
  if (!m) return null;
  const check = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (node.videoMessage) return { media: node.videoMessage, type: 'video' };
    const d = node.documentMessage;
    if (d && String(d.mimetype || '').startsWith('video/')) return { media: d, type: 'document' };
    return null;
  };
  const own = check(m);
  if (own) return own;
  for (const v of Object.values(m)) {
    const q = v && v.contextInfo && v.contextInfo.quotedMessage;
    if (q) {
      const found = check(unwrapMessage(q));
      if (found) return found;
    }
  }
  return null;
}

async function downloadToBuffer(media, type) {
  const result = await downloadContentFromMessage(media, type);
  if (Buffer.isBuffer(result)) return result;
  const chunks = [];
  for await (const chunk of result) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function toMp3(input, output) {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, ['-y', '-v', 'error', '-i', input, '-vn', '-codec:a', 'libmp3lame', '-q:a', '2', output],
      { timeout: 120 * 1000 }, (err) => (err ? reject(err) : resolve()));
  });
}

module.exports = {
  command: '#audio',
  aliases: ['#extraer', '#sacaraudio'],
  handler: async (message, sock, reply) => {
    const chat = message.key.remoteJid;
    const audio = getSourceAudio(message);
    const video = audio ? null : getSourceVideo(message);
    if (!audio && !video) {
      debugQuoted(message);
      return reply(USAGE + '\n_(Ese sticker no está en la memoria del bot: llegó antes de encenderlo o el bot se reinició. Reenvíalo al chat y vuelve a intentar.)_');
    }

    await sendReaction(sock, message, '⌛');
    const inPath = filepathTemp('sticker_audio', video ? '.mp4' : '.ogg');
    const outPath = filepathTemp('sticker_audio', '.mp3');
    try {
      if (audio) await downloadAudio(audio, inPath);
      else fs.writeFileSync(inPath, await downloadToBuffer(video.media, video.type));
      await toMp3(inPath, outPath);
      await sock.sendMessage(chat, {
        document: fs.readFileSync(outPath),
        mimetype: 'audio/mpeg',
        fileName: video ? 'audio-del-video.mp3' : 'audio-del-sticker.mp3',
        caption: video ? '🎵 *Audio del video*\nDescárgalo y úsalo donde quieras.' : '🎵 *Audio del sticker*\nDescárgalo y ponlo en tu video.',
      }, { quoted: message });
      await sendReaction(sock, message, '✅');
    } catch (err) {
      logger.error('[#audio] Error: ' + err.message);
      await sendReaction(sock, message, '❌');
      return reply('*❌ No pude extraer el audio*\n\nPrueba con otro sticker con sonido o con un video que tenga sonido.');
    } finally {
      try { fs.unlinkSync(inPath); } catch {}
      try { fs.unlinkSync(outPath); } catch {}
    }
  },
};
