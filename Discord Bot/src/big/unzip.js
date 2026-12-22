'use strict';

/** Reads a .zip file (stored or deflated entries) into memory. No extra packages needed. */

const zlib = require('node:zlib');
const { UserError } = require('../errors');

const MAX_ENTRIES = 5000;
const MAX_TOTAL = 300 * 1024 * 1024;

function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new UserError("That isn't a zip file.");
  // End of central directory: search backwards (a comment can follow it)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new UserError("That isn't a zip file.");
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ENTRIES) throw new UserError('That zip has too many files.');
  const out = [];
  let p = cdOffset;
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new UserError('That zip file is damaged.');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // folder
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new UserError('That zip file is damaged.');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.slice(start, start + compSize);
    total += size;
    if (total > MAX_TOTAL) throw new UserError('That zip is too big when unpacked.');
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      // v50.1: never unpack more than the zip says (a broken or booby-trapped zip could fill the memory)
      try { data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }); } catch { throw new UserError('That zip file is damaged.'); }
    } else throw new UserError(`That zip uses a packing method this can't open (${method}). Make it with the normal "Compress" option.`);
    if (data.length !== size) throw new UserError('That zip file is damaged.');
    out.push({ name: name.replace(/\\/g, '/'), data });
  }
  return out;
}

module.exports = { readZip };
