'use strict';

const { HttpError } = require('../lib/validate.js');

/**
 * Простой multipart/form-data парсер на буфере.
 * Достаточно для загрузки одного файла до MAX_UPLOAD_MB + текстовых полей.
 */
function parseMultipart(buffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const parts = [];
  let index = buffer.indexOf(delimiter);

  while (index !== -1) {
    const start = index + delimiter.length;
    if (buffer.slice(start, start + 2).toString() === '--') break;

    const headerEnd = buffer.indexOf('\r\n\r\n', start);
    if (headerEnd === -1) break;

    const headerText = buffer.slice(start, headerEnd).toString('utf8').replace(/^\r\n/, '');
    const next = buffer.indexOf(delimiter, headerEnd + 4);
    if (next === -1) break;

    const body = buffer.slice(headerEnd + 4, next - 2);
    parts.push({ headers: headerText, body });
    index = next;
  }

  const fields = {};
  const files = [];

  for (const part of parts) {
    const nameMatch = /name="([^"]*)"/i.exec(part.headers);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    const filenameMatch = /filename="([^"]*)"/i.exec(part.headers);
    const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(part.headers);

    if (filenameMatch && filenameMatch[1]) {
      files.push({
        field: name,
        filename: filenameMatch[1],
        contentType: (typeMatch ? typeMatch[1] : '').trim().toLowerCase(),
        buffer: part.body,
      });
    } else {
      fields[name] = part.body.toString('utf8');
    }
  }

  return { fields, files };
}

function readMultipart(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const contentType = req.headers['content-type'] || '';
    const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);

    if (!contentType.startsWith('multipart/form-data') || !boundaryMatch) {
      reject(new HttpError(400, 'BAD_CONTENT_TYPE', 'Ожидался multipart/form-data'));
      return;
    }

    const boundary = boundaryMatch[1] || boundaryMatch[2];
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, 'FILE_TOO_LARGE', 'Файл больше допустимого размера'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        resolve(parseMultipart(Buffer.concat(chunks), boundary));
      } catch {
        reject(new HttpError(400, 'BAD_MULTIPART', 'Не удалось разобрать форму'));
      }
    });

    req.on('error', reject);
  });
}

module.exports = { readMultipart, parseMultipart };
