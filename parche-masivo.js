'use strict';

// Parche del modo masivo: registra el plugin en index.js y le enseña a
// convertir fotos/videos que llegan sin comando cuando #masivo está activo.
// Se corre una sola vez desde la carpeta del bot:  node parche-masivo.js
// Es seguro repetirlo: si ya está aplicado, no cambia nada.

const fs = require('fs');
const file = 'index.js';
let src = fs.readFileSync(file, 'utf8');
let cambios = 0;

// 1) Registrar el plugin en la lista de index.js
if (!src.includes("'masivo'")) {
  const antes = "'yape'])";
  if (!src.includes(antes)) {
    console.log('✗ No encontré la lista de plugins en index.js.');
    process.exit(1);
  }
  src = src.replace(antes, "'yape', 'masivo'])");
  cambios++;
}

// 2) Dejar pasar fotos/videos sin texto (si no, nunca llegan al modo masivo)
if (!src.includes('!message.message?.imageMessage')) {
  const antes = 'if (!body) return;';
  if (!src.includes(antes)) {
    console.log('✗ No encontré el corte por mensaje vacío en index.js.');
    process.exit(1);
  }
  src = src.replace(
    antes,
    'if (!body && !message.message?.imageMessage && !message.message?.videoMessage) return;',
  );
  cambios++;
}

// 3) Cuando no hay comando, ofrecer el mensaje al modo masivo
if (!src.includes('masivo?.tryAuto')) {
  const antes = '  const plugin = commands.get(cmd);\n  if (!plugin || !firstTime(message, session.handledIds)) return;\n';
  if (!src.includes(antes)) {
    console.log('✗ No encontré el punto de comandos en index.js.');
    process.exit(1);
  }
  src = src.replace(
    antes,
    '  const plugin = commands.get(cmd);\n  if (!firstTime(message, session.handledIds)) return;\n',
  );

  const ancla = '  const owner = fromMe || isOwnerMessage(message.key, senderId);\n';
  if (!src.includes(ancla)) {
    console.log('✗ No encontré la línea del dueño en index.js.');
    process.exit(1);
  }
  const rama = ancla + [
    '',
    '  if (!plugin) {',
    "    const masivo = commands.get('#masivo');",
    '    if (masivo?.tryAuto && (owner || isChatAllowed(isGroup, chatId))) {',
    '      const replyM = async (txt) => {',
    '        try { return await session.sock.sendMessage(chatId, { text: `*[bot]* ${txt}` }, { quoted: message }); } catch {}',
    '      };',
    '      await withConnectedSocket(session, (sock) => masivo.tryAuto(message, sock, replyM, isGroup, owner));',
    '    }',
    '    return;',
    '  }',
    '',
  ].join('\n');
  src = src.replace(ancla, rama);
  cambios++;
}

if (cambios) {
  fs.writeFileSync(file, src);
  console.log(`✅ index.js actualizado (${cambios} cambios).`);
} else {
  console.log('ℹ️ El parche ya estaba aplicado.');
}
