'use strict';

// Cada mensaje de grupo trae una firma XEdDSA. libsignal la verifica con curve25519-js, escrito en JS puro,
// y en el celular cada verificación tarda decenas de milisegundos, casi todo el tiempo de la carga.
// Aquí la clave se convierte a Ed25519 y la firma se verifica con el crypto nativo de Node.
// Si la verificación nativa no acepta la firma, se usa la original, así que se aceptan las mismas firmas que antes.

const crypto = require('crypto');

const P = (1n << 255n) - 19n;
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const MAX_CACHED_KEYS = 2000;

function modPow(base, exp) {
  let result = 1n;
  base %= P;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % P;
    base = (base * base) % P;
    exp >>= 1n;
  }
  return result;
}

// Convierte la clave pública de X25519 a Ed25519 con y = (u - 1) / (u + 1), módulo P.
function edwardsKey(montgomery, signBit) {
  let u = 0n;
  for (let i = 31; i >= 0; i--) u = (u << 8n) | BigInt(montgomery[i]);
  u &= (1n << 255n) - 1n;
  let y = ((u - 1n + P) % P) * modPow(u + 1n, P - 2n) % P;
  const out = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) { out[i] = Number(y & 0xffn); y >>= 8n; }
  out[31] |= signBit;
  return crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, out]), format: 'der', type: 'spki' });
}

const keys = new Map();

function cachedKey(montgomery, signBit) {
  const id = montgomery.toString('hex') + signBit;
  let key = keys.get(id);
  if (!key) {
    key = edwardsKey(montgomery, signBit);
    if (keys.size >= MAX_CACHED_KEYS) keys.delete(keys.keys().next().value);
    keys.set(id, key);
  }
  return key;
}

function nativeVerify(pubKey, msg, sig) {
  const montgomery = pubKey.byteLength === 33 ? pubKey.subarray(1) : pubKey;
  const edSig = Buffer.from(sig);
  const signBit = edSig[63] & 0x80;
  edSig[63] &= 0x7f;
  return crypto.verify(null, msg, cachedKey(montgomery, signBit), edSig);
}

let installed = false;

function installFastVerify() {
  if (installed) return;
  installed = true;
  let curve;
  try {
    curve = require('libsignal/src/curve.js');
  } catch {
    return;
  }
  const original = curve.verifySignature;
  if (typeof original !== 'function') return;
  curve.verifySignature = function verifySignature(pubKey, msg, sig, isInit) {
    if (!isInit && Buffer.isBuffer(pubKey) && msg && sig?.byteLength === 64
      && (pubKey.byteLength === 33 ? pubKey[0] === 5 : false)) {
      try {
        if (nativeVerify(pubKey, msg, sig)) return true;
      } catch {}
    }
    return original.call(this, pubKey, msg, sig, isInit);
  };
}

module.exports = { installFastVerify, nativeVerify };
