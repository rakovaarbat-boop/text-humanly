'use strict';

const { parseDocx } = require('./docx.js');
const { parsePdf } = require('./pdf.js');
const { HttpError } = require('../lib/validate.js');

const SIGNATURES = {
  docx: Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  pdf: Buffer.from('%PDF'),
};

function detectFormat(filename, buffer) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.txt')) return 'txt';

  if (buffer.subarray(0, 4).equals(SIGNATURES.docx)) return 'docx';
  if (buffer.subarray(0, 4).toString() === '%PDF') return 'pdf';
  return null;
}

/**
 * Извлекает текст из загруженного файла.
 * Файл живёт только в памяти: на диск ничего не пишется.
 */
function extractText(filename, buffer) {
  const format = detectFormat(filename, buffer);

  if (!format) {
    throw new HttpError(
      400,
      'UNSUPPORTED_FORMAT',
      'Поддерживаются только .docx, .pdf и .txt'
    );
  }

  if (format === 'docx') {
    if (!buffer.subarray(0, 4).equals(SIGNATURES.docx)) {
      throw new HttpError(400, 'BAD_FILE', 'Файл повреждён или это не .docx');
    }
    try {
      const text = parseDocx(buffer);
      if (!text.trim()) {
        throw new HttpError(400, 'NO_TEXT', 'В документе нет текста — скопируйте текст вручную');
      }
      return { text, format };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'BAD_DOCX', 'Не удалось прочитать .docx. Попробуйте другой файл');
    }
  }

  if (format === 'pdf') {
    if (buffer.subarray(0, 4).toString() !== '%PDF') {
      throw new HttpError(400, 'BAD_FILE', 'Файл повреждён или это не .pdf');
    }
    const text = parsePdf(buffer);
    if (!text.trim()) {
      throw new HttpError(
        400,
        'PDF_NO_TEXT',
        'PDF без текста — скопируйте текст вручную'
      );
    }
    return { text, format };
  }

  return { text: buffer.toString('utf8').replace(/^\uFEFF/, ''), format: 'txt' };
}

module.exports = { extractText, detectFormat };
