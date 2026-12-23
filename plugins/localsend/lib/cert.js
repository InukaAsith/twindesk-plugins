// TwinDesk plugins. GPL-3.0, see LICENSE.
// The self-signed certificate LocalSend devices know this computer by, made once, in plain Node (ECDSA P-256, X.509 v3).
// Its SHA-256 is the fingerprint.
'use strict';

const crypto = require('crypto');

function tlv(tag, ...parts) {
  const body = Buffer.concat(parts);
  const n = body.length;
  return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), body]);
}
const seq = (...x) => tlv(0x30, ...x);
const hex = (tag, h) => tlv(tag, Buffer.from(h, 'hex'));
const SHA256_ECDSA = seq(hex(0x06, '2a8648ce3d040302'));
const time = (d) => { // UTCTime until 2049, then GeneralizedTime
  const s = d.toISOString().replace(/[-:T]|\.\d+/g, '');
  return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(s.slice(2))) : tlv(0x18, Buffer.from(s));
};

function make({ days = 7300 } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const serial = crypto.randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive, never a leading zero
  const name = seq(tlv(0x31, seq(hex(0x06, '550403'), tlv(0x0c, Buffer.from('LocalSend User'))))); // nothing about this computer
  const tbs = seq(
    tlv(0xa0, hex(0x02, '02')), tlv(0x02, serial), SHA256_ECDSA, name,
    seq(time(new Date(Date.now() - 86400000)), time(new Date(Date.now() + days * 86400000))),
    name, publicKey.export({ type: 'spki', format: 'der' }),
    tlv(0xa3, seq(seq(hex(0x06, '551d13'), hex(0x01, 'ff'), tlv(0x04, seq())))), // basicConstraints: not an authority
  );
  const der = seq(tbs, SHA256_ECDSA, tlv(0x03, Buffer.from([0]), crypto.sign('sha256', tbs, privateKey)));
  const cert = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert };
}

const fingerprint = (der) => crypto.createHash('sha256').update(der).digest('hex').toUpperCase();

// The kept one, if it's whole and lasts another month; else null.
function read(text) {
  try {
    const { key, cert } = JSON.parse(text);
    const x = new crypto.X509Certificate(cert);
    if (!x.checkPrivateKey(crypto.createPrivateKey(key)) || Date.parse(x.validTo) < Date.now() + 30 * 86400000) return null;
    return { key, cert, fp: fingerprint(x.raw) };
  } catch (_) { return null; }
}

// store: {get() → text, set(text)}
function identity(store) {
  const had = read(store.get());
  if (had) return had;
  const text = JSON.stringify(make());
  store.set(text);
  return read(text);
}

module.exports = { identity, make, read, fingerprint };
