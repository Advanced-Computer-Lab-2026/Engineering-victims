const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { httpError } = require('./internshipWorkflow');

/**
 * Private file storage for internship evidence (spec §5 Document service, §6).
 *
 * Files are written outside any statically served folder under a random key,
 * so a URL can never reach them directly: every read goes through the
 * authorized download endpoint. Only metadata and the key go in the database.
 *
 * Set INTERNSHIP_STORAGE_DIR to move the store (e.g. to a mounted volume).
 */
const storageDir = () => process.env.INTERNSHIP_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'internship-documents');

/** Accepted types, checked against both the declared type and the file's own leading bytes. */
const FILE_TYPES = {
  'application/pdf': { label: 'PDF', matches: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  'image/png': { label: 'PNG', matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { label: 'JPEG', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
};

/**
 * No antivirus engine is available on this server, so instead of claiming a
 * scan we refuse the PDF features malware relies on: embedded JavaScript,
 * launch actions and embedded files. Ordinary signed letters and scans pass.
 */
const UNSAFE_PDF_MARKERS = [/\/JavaScript\b/, /\/JS\b/, /\/Launch\b/, /\/EmbeddedFiles?\b/];

const cleanFileName = (name) => {
  const base = path.basename(String(name || '')).replace(/[^\w.\- ()]+/g, '_').trim();
  return (base || 'document').slice(0, 200);
};

/** Throws a 400/413/415 with a specific message, or returns what to store. */
const inspectUpload = ({ buffer, mimeType, fileName, maxBytes }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw httpError(400, 'The file is empty. Choose the file again and retry.');
  if (buffer.length > maxBytes) {
    throw httpError(413, `The file is ${(buffer.length / 1048576).toFixed(1)} MB; the limit is ${Math.round(maxBytes / 1048576)} MB.`);
  }
  const type = FILE_TYPES[mimeType];
  if (!type) throw httpError(415, 'Upload a PDF, PNG or JPEG file.');
  if (!type.matches(buffer)) throw httpError(415, `The file does not look like a real ${type.label}. Export it again and retry.`);
  if (mimeType === 'application/pdf') {
    const text = buffer.toString('latin1');
    if (UNSAFE_PDF_MARKERS.some((marker) => marker.test(text))) {
      throw httpError(415, 'This PDF contains scripts or embedded files, which are not accepted. Print it to a plain PDF and retry.');
    }
  }
  return {
    originalName: cleanFileName(fileName),
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    sizeBytes: buffer.length,
  };
};

const keyPath = (storageKey) => {
  if (!/^[0-9a-f-]{36}$/.test(storageKey)) throw httpError(400, 'Invalid storage key.');
  return path.join(storageDir(), storageKey);
};

const saveFile = async (buffer) => {
  const storageKey = crypto.randomUUID();
  await fs.mkdir(storageDir(), { recursive: true, mode: 0o700 });
  await fs.writeFile(keyPath(storageKey), buffer, { mode: 0o600, flag: 'wx' });
  return storageKey;
};

const readFile = async (storageKey) => {
  try {
    return await fs.readFile(keyPath(storageKey));
  } catch (err) {
    if (err.code === 'ENOENT') throw httpError(410, 'The stored file is no longer available. Ask the student to upload it again.');
    throw err;
  }
};

const removeFile = async (storageKey) => {
  await fs.rm(keyPath(storageKey), { force: true });
};

module.exports = { FILE_TYPES, inspectUpload, saveFile, readFile, removeFile, storageDir, cleanFileName };
