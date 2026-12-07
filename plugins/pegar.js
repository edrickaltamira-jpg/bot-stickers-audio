'use strict';

// Plugins nuevos para BotStickers:
//  #guardaraudio — responde a un audio (MP3, nota de voz, el archivo de
//                  #audio) y lo guarda como TU audio listo para pegar.
//  #pegar        — responde a una foto o video y crea un sticker CON
//                  SONIDO usando tu audio guardado.
// El audio guardado es por número y queda en plugins/pegar-data/.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { getMessageContent, unwrapMessage, sendReaction, filepathTemp } = require('../utils/common');
const { downloadContentFromMessage } = require('../utils/baileys');
const { sendSoundSticker } = require('../utils/soundSticker');
const { resolveFfmpegPath } = require('../utils/ffmpegBin');
const logger = require('../utils/logger');

const ffmpegPath = resolveFfmpegPath();
const DATA_DIR = path.join(__dirname, 'pegar-data');
const MAX_VIDEO_SECONDS = 15;

const USAGE_SAVE = [
  '',
  '╭─「 *GUARDAR AUDIO* 」',
  '╰─ _Tu audio para pegar en stickers_',
  '',
  'Responde a un *audio* con:',
  '',
  '› *#guardaraudio*',
  '',
  'Puede ser el MP3 que te dio *#audio*, una nota de voz',
  'o cualquier archivo de audio. Queda guardado para ti.',
  '',
  'Después responde a una foto o video con *#pegar*.',
  '',
].join('\n');

const USAGE_PASTE = [
  '',
  '╭─「 *PEGAR AUDIO* 」',
  '╰─ _Sticker con tu audio guardado_',
  '',
  'Responde a una *foto o video* con:',
  '',
  '› *#pegar*',
  '',
  'Primero necesitas un audio guardado:',
  'responde a un audio con *#guardaraudio*.',
  '',
].join('\n');

function senderKey(message, sock) {
  if (message.key && message.key.fromMe && sock && sock.user && sock.user.id) {
    return String(sock.user.id).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  }
  const jid = (message.key && (message.key.participant || message.key.remoteJid)) || '';
  return String(jid).split('@')[0].split(':')[0].replace(/[^0-9]/g, '') || 'anon';
}

function audioFileFor(key) { return path.join(DATA_DIR, `${key}.ogg`); }
function metaFileFor(key) { return path.join(DATA_DIR, `${key}.json`); }

function findDeep(node, key, depth) {
  if (!node || typeof node !== 'object' || depth > 8) return null;
  if (node[key] && typeof node[key] === 'object') return node[key];
  for (const v of Object.values(node)) {
    const f = findDeep(v, key, depth + 1);
    if (f) return f;
  }
  return null;
}

function getQuoted(message) {
  const m = unwrapMessage(message.message);
  if (!m) return null;
  for (const v of Object.values(m)) {
    const q = v && v.contextInfo && v.contextInfo.quotedMessage;
    if (q) return unwrapMessage(q);
  }
  return null;
}

// Devuelve { media, type } del audio citado/enviado (audio o documento-audio).
function pickAudio(message) {
  const own = unwrapMessage(message.message);
  const quoted = getQuoted(message);
  for (const src of [quoted, own]) {
    if (!src) continue;
    const a = findDeep(src, 'audioMessage', 0);
    if (a) return { media: a, type: 'audio' };
    const d = findDeep(src, 'documentMessage', 0);
    if (d && String(d.mimetype || '').startsWith('audio/')) return { media: d, type: 'document' };
  }
  return null;
}

// Devuelve { media, type, isVideo } de la foto/video citado o enviado.
function pickVisual(message) {
  const own = unwrapMessage(message.message);
  const quoted = getQuoted(message);
  for (const src of [quoted, own]) {
    if (!src) continue;
    const img = findDeep(src, 'imageMessage', 0);
    if (img) return { media: img, type: 'image', isVideo: false };
    const vid = findDeep(src, 'videoMessage', 0);
    if (vid) return { media: vid, type: 'video', isVideo: true };
    const d = findDeep(src, 'documentMessage', 0);
    if (d) {
      const mime = String(d.mimetype || '');
      if (mime.startsWith('image/')) return { media: d, type: 'document', isVideo: false };
      if (mime.startsWith('video/')) return { media: d, type: 'document', isVideo: true };
    }
  }
  return null;
}

async function downloadMedia(media, type, outPath) {
  const result = await downloadContentFromMessage(media, type);
  if (Buffer.isBuffer(result)) { fs.writeFileSync(outPath, result); return; }
  const chunks = [];
  for await (const chunk of result) chunks.push(chunk);
  fs.writeFileSync(outPath, Buffer.concat(chunks));
}

function runFfmpeg(args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, args, { timeout: timeoutMs || 120 * 1000, maxBuffer: 20 * 1024 * 1024 },
      (err, _out, stderr) => {
        if (err) { err.ffmpegStderr = stderr; return reject(err); }
        resolve(stderr || '');
      });
  });
}

async function probeSeconds(file) {
  try {
    const stderr = await runFfmpeg(['-i', file], 30 * 1000).catch((e) => e.ffmpegStderr || '');
    const d = String(stderr).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (!d) return 0;
    return Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
  } catch { return 0; }
}

async function handleSave(message, sock, reply) {
  const chat = message.key.remoteJid;
  const src = pickAudio(message);
  if (!src) return reply(USAGE_SAVE);
  await sendReaction(sock, message, '⌛');
  const inPath = filepathTemp('pegar_in', '.bin');
  const outPath = filepathTemp('pegar_out', '.ogg');
  try {
    await downloadMedia(src.media, src.type, inPath);
    const seconds = await probeSeconds(inPath);
    // Formato de los stickers con sonido: Ogg Opus mono 48 kHz.
    await runFfmpeg(['-y', '-v', 'error', '-i', inPath, '-vn', '-codec:a', 'libopus', '-ac', '1', '-ar', '48000', '-b:a', '48k', outPath]);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const key = senderKey(message, sock);
    fs.copyFileSync(outPath, audioFileFor(key));
    fs.writeFileSync(metaFileFor(key), JSON.stringify({ seconds: Math.round(seconds) || 0 }));
    await sendReaction(sock, message, '✅');
    return reply(`*🎵 Audio guardado*${seconds ? ` (${Math.round(seconds)} s)` : ''}\n\nAhora responde a una *foto o video* con *#pegar* y te creo el sticker con este sonido.`);
  } catch (err) {
    logger.error('[#guardaraudio] Error: ' + err.message);
    await sendReaction(sock, message, '❌');
    return reply('*❌ No pude guardar ese audio*\n\nPrueba con el archivo MP3 que te dio #audio o con una nota de voz.');
  } finally {
    try { fs.unlinkSync(inPath); } catch {}
    try { fs.unlinkSync(outPath); } catch {}
  }
}

const PAD_FILTER = 'scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';

async function toWebP(input, isVideo, outPath) {
  if (!isVideo) {
    await runFfmpeg(['-y', '-v', 'error', '-i', input, '-vf', PAD_FILTER, '-vcodec', 'libwebp', '-q:v', '80', '-an', '-frames:v', '1', outPath]);
    return;
  }
  const levels = [60, 40, 20];
  for (const q of levels) {
    await runFfmpeg(['-y', '-v', 'error', '-i', input, '-t', String(MAX_VIDEO_SECONDS), '-vf', `fps=12,${PAD_FILTER}`, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', String(q), '-loop', '0', '-an', outPath]);
    if (fs.statSync(outPath).size <= 950 * 1024) return;
  }
}

async function handlePaste(message, sock, reply) {
  const chat = message.key.remoteJid;
  const key = senderKey(message, sock);
  const audioPath = audioFileFor(key);
  if (!fs.existsSync(audioPath)) return reply(USAGE_PASTE);
  const visual = pickVisual(message);
  if (!visual) return reply(USAGE_PASTE);
  await sendReaction(sock, message, '⌛');
  const inPath = filepathTemp('pegar_media', '.bin');
  const webpPath = filepathTemp('pegar_stk', '.webp');
  try {
    await downloadMedia(visual.media, visual.type, inPath);
    await toWebP(inPath, visual.isVideo, webpPath);
    let seconds = 0;
    try { seconds = JSON.parse(fs.readFileSync(metaFileFor(key), 'utf8')).seconds || 0; } catch {}
    await sendSoundSticker(sock, chat, {
      sticker: fs.readFileSync(webpPath),
      audio: fs.readFileSync(audioPath),
      seconds: seconds || undefined,
    }, { quoted: message });
    await sendReaction(sock, message, '✅');
  } catch (err) {
    logger.error('[#pegar] Error: ' + err.message);
    await sendReaction(sock, message, '❌');
    return reply('*❌ No pude crear el sticker*\n\nPrueba con otra foto o un video más corto.');
  } finally {
    try { fs.unlinkSync(inPath); } catch {}
    try { fs.unlinkSync(webpPath); } catch {}
  }
}

module.exports = {
  command: '#pegar',
  aliases: ['#guardaraudio', '#copiar'],
  handler: async (message, sock, reply) => {
    const body = getMessageContent(message) || '';
    if (/^#(guardaraudio|copiar)\b/i.test(body.trim())) return handleSave(message, sock, reply);
    return handlePaste(message, sock, reply);
  },
};
