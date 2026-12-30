'use strict';
const zlib = require('node:zlib');

// Returns null for a safe archive, otherwise a message for the publisher.
module.exports = (gz) => {
  let tar;
  try {
    tar = zlib.gunzipSync(gz, { maxOutputLength: 16 * 1024 * 1024 });
  } catch {
    return 'Not a gzip file, or larger than 16 MB unpacked.';
  }
  const str = (b, from, len) => b.toString('utf8', from, from + len).split('\0')[0];
  const tops = new Set();
  let files = 0;
  for (let at = 0; at + 512 <= tar.length; ) {
    const h = tar.subarray(at, at + 512);
    if (h.every((x) => x === 0)) break;
    const prefix = h.toString('latin1', 257, 263) === 'ustar\0' ? str(h, 345, 155) : '';
    const path = (prefix ? prefix + '/' : '') + str(h, 0, 100);
    const type = String.fromCharCode(h[156]);
    const size = str(h, 124, 12).trim();
    if (!['0', '\0', '5'].includes(type)) return 'Links and extended headers are not allowed. Use tar --format=ustar.';
    if (!/^[0-7]+$/.test(size)) return 'Damaged archive.';
    const parts = path.replace(/\/$/, '').split('/');
    if (path.startsWith('/') || path.includes('\\') || parts.includes('..') || parts.includes('.') || parts.includes(''))
      return `Unsafe path: ${path}`;
    if (type !== '5') {
      if (parts.length < 2) return 'Put all files inside one top folder.';
      files++;
    }
    tops.add(parts[0]);
    at += 512 + Math.ceil(parseInt(size, 8) / 512) * 512;
    if (at > tar.length) return 'Damaged archive.';
  }
  return files && tops.size === 1 ? null : 'Put all files inside one top folder.';
};
