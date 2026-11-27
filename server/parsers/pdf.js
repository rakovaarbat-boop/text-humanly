'use strict';

const zlib = require('node:zlib');

/**
 * Простое извлечение текста из PDF без OCR.
 * Читает несжатые и deflate-потоки, вытаскивает строки из Tj/TJ.
 * Для сканов без текстового слоя вернёт пустую строку — вызывающий
 * код должен показать ошибку «PDF без текста».
 */

function decodePdfString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const char = raw[i];
    if (char === '\\') {
      const next = raw[i + 1];
      if (next === undefined) break;
      const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
      if (map[next]) {
        out += map[next];
        i += 1;
      } else if (/[0-7]/.test(next)) {
        let oct = next;
        while (oct.length < 3 && /[0-7]/.test(raw[i + 1 + oct.length] || '')) {
          oct += raw[i + 1 + oct.length];
        }
        out += String.fromCharCode(Number.parseInt(oct, 8));
        i += oct.length;
      } else {
        out += next;
        i += 1;
      }
    } else {
      out += char;
    }
  }
  return out;
}

function extractFromContent(content) {
  const pieces = [];
  const regex = /\((?:\\.|[^\\()])*\)/g;
  let match = regex.exec(content);
  while (match) {
    pieces.push(decodePdfString(match[0].slice(1, -1)));
    match = regex.exec(content);
  }
  return pieces.join(' ');
}

function parsePdf(buffer) {
  const text = buffer.toString('latin1');
  const chunks = [];

  const streamRegex = /stream\r?\n?([\s\S]*?)endstream/g;
  let match = streamRegex.exec(text);
  while (match) {
    const raw = Buffer.from(match[1], 'latin1');
    let content = null;
    try {
      content = zlib.inflateSync(raw).toString('latin1');
    } catch {
      try {
        content = zlib.inflateRawSync(raw).toString('latin1');
      } catch {
        content = raw.toString('latin1');
      }
    }
    if (content && /(Tj|TJ)/.test(content)) {
      chunks.push(extractFromContent(content));
    }
    match = streamRegex.exec(text);
  }

  const result = chunks
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Кириллица в PDF часто в кодировке, которую без шрифтовых карт не прочитать.
  const hasReadable = /[A-Za-zА-Яа-яЁё0-9]{3,}/.test(result);
  return hasReadable ? result : '';
}

module.exports = { parsePdf };
