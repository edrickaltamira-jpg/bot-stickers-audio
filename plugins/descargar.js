'use strict';

// Plugin nuevo para BotStickers: #descargar <link>
// Descarga un video con yt-dlp y lo envía al chat como video normal,
// para poder responderle luego con #recortar y después con #sticker.
// Requiere yt-dlp instalado en Termux (pkg install -y yt-dlp).

const fs = require('fs');
const { execFile } = require('child_process');
const { getMessageContent, unwrapMessage, sendReaction, filepathTemp } = require('../utils/common');
const logger = require('../utils/logger');

const TIMEOUT = 3 * 60 * 1000;
const MAX_MB = 64;

const USAGE = [
  '',
  '╭─「 *DESCARGAR VIDEO* 」',
  '╰─ _Video listo para recortar_',
  '',
  'Uso:',
  '',
  '› *#descargar <link>*',
  ' Descarga el video del enlace y lo envía al chat.',
  '',
  'Sirve con TikTok, YouTube, Facebook, X, Instagram y Pinterest.',
  '',
  'Después: responde al video con *#recortar* y luego con *#sticker*.',
  '',
].join('\n');

function findUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s]+/i);
  return m ? m[0] : null;
}

function quotedText(message) {
  const m = unwrapMessage(message.message);
  if (!m) return '';
  for (const v of Object.values(m)) {
    const q = v && v.contextInfo && v.contextInfo.quotedMessage;
    if (q) {
      const qm = unwrapMessage(q);
      if (qm) return getMessageContent({ message: q });
    }
  }
  return '';
}

function runYtDlp(url, outPath) {
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', [
      '--no-playlist',
      '--no-warnings',
      '--max-filesize', `${MAX_MB}M`,
      '--merge-output-format', 'mp4',
      '-o', outPath,
      url,
    ], { timeout: TIMEOUT, maxBuffer: 10 * 1024 * 1024 }, (err) => {
      if (err) return reject(err);
      resolve();
    });
  });
}

module.exports = {
  command: '#descargar',
  aliases: ['#dl', '#video', '#descarga'],
  handler: async (message, sock, reply) => {
    const chat = message.key.remoteJid;
    const body = getMessageContent(message);
    const url = findUrl(body) || findUrl(quotedText(message));

    if (!url) return reply(USAGE);

    await sendReaction(sock, message, '⌛');
    const outPath = filepathTemp('descarga', '.mp4');
    try {
      await runYtDlp(url, outPath);
      if (!fs.existsSync(outPath)) throw new Error('yt-dlp no produjo archivo');
      const size = fs.statSync(outPath).size;
      if (!size) throw new Error('archivo vacío');
      await sock.sendMessage(chat, {
        video: fs.readFileSync(outPath),
        mimetype: 'video/mp4',
        caption: '📥 *Video descargado*\nAhora respóndelo con *#recortar* y luego con *#sticker*.',
      }, { quoted: message });
      await sendReaction(sock, message, '✅');
    } catch (err) {
      logger.error('[#descargar] Error: ' + err.message);
      await sendReaction(sock, message, '❌');
      const notFound = /not found|ENOENT/i.test(err.message);
      return reply(notFound
        ? '*❌ Falta yt-dlp*\n\nInstálalo en Termux con: `pkg install -y yt-dlp`'
        : '*❌ No pude descargar el video*\n\nRevisa que el enlace sea válido y público, e inténtalo de nuevo.');
    } finally {
      try { fs.unlinkSync(outPath); } catch {}
    }
  },
};
