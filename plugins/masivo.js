'use strict';

// Modo masivo: con `#masivo on` (solo el dueño), todo video o foto que llegue
// a ese chat se convierte en sticker automáticamente, sin escribir comandos.
// Videos → sticker con sonido (vía #sticker); fotos → sticker normal (#s).
// Las conversiones van en cola por chat, con pausa entre cada una, para no
// saturar WhatsApp. El estado se guarda en config/masivo.json y sobrevive
// reinicios. index.js llama a tryAuto() cuando un mensaje no trae comando.

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const { getMessageContent, unwrapMessage } = require('../utils/common');
const { checkRateLimit } = require('../utils/rateLimit');
const { getSetting } = require('../config/settings');
const stickers = require('./stickers');

const STATE_FILE = path.join(__dirname, '..', 'config', 'masivo.json');
const GAP_MS = 6000;
const MAX_PENDING = 15;

function loadState() {
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return new Set(Array.isArray(data) ? data : []);
  } catch {
    return new Set();
  }
}

const activos = loadState();

function saveState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify([...activos]));
  } catch (e) {
    logger.error(`#masivo: no se pudo guardar el estado: ${e.message}`);
  }
}

// Copia el mensaje cambiando solo el texto (caption) del video/foto, para que
// el plugin de stickers lo trate como si trajeras el comando escrito: el
// handler de stickers lee el comando desde el propio mensaje. Copia nivel por
// nivel para no tocar los datos binarios del archivo (mediaKey, hashes…).
function withCaption(message, caption) {
  const copy = { ...message, message: { ...message.message } };
  let level = copy.message;
  for (let i = 0; i < 5; i++) {
    if (level.videoMessage) {
      level.videoMessage = { ...level.videoMessage, caption };
      return copy;
    }
    if (level.imageMessage) {
      level.imageMessage = { ...level.imageMessage, caption };
      return copy;
    }
    const wrapKey = Object.keys(level).find((k) => level[k] && typeof level[k] === 'object' && level[k].message);
    if (!wrapKey) break;
    level[wrapKey] = { ...level[wrapKey], message: { ...level[wrapKey].message } };
    level = level[wrapKey].message;
  }
  return copy;
}

const colas = new Map();

function enqueue(chatId, task) {
  let q = colas.get(chatId);
  if (!q) {
    q = { chain: Promise.resolve(), pending: 0, lastEnd: 0 };
    colas.set(chatId, q);
  }
  if (q.pending >= MAX_PENDING) {
    logger.info(`#masivo: cola llena en ${chatId}, se descarta un archivo.`);
    return;
  }
  q.pending++;
  q.chain = q.chain.then(async () => {
    const wait = q.lastEnd + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      await task();
    } catch (e) {
      logger.error(`#masivo: error convirtiendo: ${e?.stack || e}`);
    } finally {
      q.lastEnd = Date.now();
      q.pending--;
    }
  });
}

async function tryAuto(message, sock, reply, isGroup, owner) {
  const chatId = message.key?.remoteJid;
  if (!chatId || !activos.has(chatId)) return;
  if (message.key.fromMe) return;

  const m = unwrapMessage(message.message);
  const isVideo = !!m?.videoMessage;
  const isImage = !!m?.imageMessage;
  if (!isVideo && !isImage) return;

  // Si trae texto que empieza con #, era un comando (o intento): no tocar.
  if (getMessageContent(message).startsWith('#')) return;

  if (!owner) {
    const senderId = (message.key.participant || chatId).replace(/:\d+@/, '@');
    const limit = checkRateLimit(senderId, {
      chatId,
      isGroup,
      heavy: true,
      sticker: true,
      exempt: false,
      full: getSetting('rateLimit') !== false,
    });
    if (limit.limited) return;
  }

  enqueue(chatId, async () => {
    const fake = withCaption(message, isVideo ? '#sticker' : '#s');
    fake.commandLog = 'Modo masivo';
    await stickers.handler(fake, sock, reply, isGroup, '', owner);
  });
}

const handler = async (message, sock, reply, _isGroup, body) => {
  const chatId = message.key.remoteJid;
  const arg = (body || '').trim().split(/\s+/)[1]?.toLowerCase();

  if (arg === 'on') {
    activos.add(chatId);
    saveState();
    return reply(
      '*🔁 Modo masivo ACTIVADO*\n\n' +
      'Desde ahora, todo video o foto que llegue a este chat se convierte en sticker automáticamente:\n' +
      '› Videos → sticker *con sonido*\n' +
      '› Fotos → sticker normal\n\n' +
      'Salen en cola, uno por uno con unos segundos de pausa.\n' +
      'Para apagarlo: `#masivo off`',
    );
  }
  if (arg === 'off') {
    activos.delete(chatId);
    saveState();
    return reply(
      '*🔁 Modo masivo DESACTIVADO*\n\n' +
      'Ya no convierto nada automáticamente en este chat.\n' +
      'Para reactivarlo: `#masivo on`',
    );
  }
  return reply(
    `*🔁 Modo masivo:* ${activos.has(chatId) ? 'ACTIVADO ✅' : 'DESACTIVADO'} en este chat\n\n` +
    '`#masivo on` para activarlo · `#masivo off` para apagarlo',
  );
};

const isActive = (chatId) => activos.has(chatId);

module.exports = { command: '#masivo', aliases: [], ownerOnly: true, handler, tryAuto, isActive };
