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
    // Тело больше лимита не буферизуем, но и не рвём соединение:
    // обрыв сокета превращается в 502 от обратного прокси вместо 413.
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (tooLarge) {
        reject(new HttpError(413, 'FILE_TOO_LARGE', 'Файл больше допустимого размера'));
        return;
      }
      try {
        resolve(parseMultipart(Buffer.concat(chunks), boundary));
      } catch {
        reject(new HttpError(400, 'BAD_MULTIPART', 'Не удалось разобрать форму'));
      }
    });

    req.on('error', reject);
    req.on('aborted', () => {
      reject(new HttpError(400, 'REQUEST_ABORTED', 'Загрузка прервана'));
    });
  });
}

module.exports = { readMultipart, parseMultipart };
