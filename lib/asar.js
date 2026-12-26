import { closeSync, openSync, readSync } from 'node:fs';

const MAX_HEADER_BYTES = 64 * 1024 * 1024;
const MAX_PACKAGE_JSON_BYTES = 1024 * 1024;

function readExact(fd, length, position, what) {
  const buffer = Buffer.alloc(length);
  const read = readSync(fd, buffer, 0, length, position);
  if (read !== length) throw new Error(`invalid asar: short ${what}`);
  return buffer;
}

/** Read the root package.json embedded in an Electron app.asar archive. */
export function readAsarPackage(asarPath) {
  // Inside an Electron host, patched fs treats any *.asar path as an archive
  // and refuses raw reads of the archive itself; noAsar disables that layer.
  const previousNoAsar = process.noAsar;
  process.noAsar = true;
  let fd;
  try {
    fd = openSync(asarPath, 'r');
    const head = readExact(fd, 16, 0, 'header');
    const headerPickleSize = head.readUInt32LE(4);
    const jsonLength = head.readUInt32LE(12);
    if (jsonLength <= 0 || jsonLength > MAX_HEADER_BYTES) throw new Error('invalid asar: unreasonable header length');
    const header = JSON.parse(readExact(fd, jsonLength, 16, 'header json').toString('utf8'));
    const entry = header?.files?.['package.json'];
    if (!entry || entry.files || typeof entry.offset !== 'string') throw new Error('invalid asar: package.json entry missing');
    const size = Number(entry.size);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_PACKAGE_JSON_BYTES) throw new Error('invalid asar: unreasonable package.json length');
    const content = readExact(fd, size, 8 + headerPickleSize + Number(entry.offset), 'package.json');
    return JSON.parse(content.toString('utf8'));
  } finally {
    if (fd !== undefined) closeSync(fd);
    if (previousNoAsar === undefined) delete process.noAsar;
    else process.noAsar = previousNoAsar;
  }
}

export function readAsarVersion(asarPath) {
  const version = readAsarPackage(asarPath)?.version;
  if (typeof version !== 'string' || version === '') throw new Error(`invalid asar: no version in ${asarPath}`);
  return version;
}
