'use strict';

const { readZipEntries } = require('./zip.js');

const decodeXml = (value) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

const HEADING_BY_STYLE = {
  Heading1: '#',
  Heading2: '##',
  Heading3: '###',
  heading1: '#',
  heading2: '##',
  heading3: '###',
  '1': '#',
  '2': '##',
  '3': '###',
};

/**
 * .docx → markdown-подобный текст с заголовками, списками и выделениями.
 */
function parseDocx(buffer) {
  const entries = readZipEntries(buffer);
  const xmlBuffer = entries.get('word/document.xml');
  if (!xmlBuffer) throw new Error('DOCX: не найден word/document.xml');

  const xml = xmlBuffer.toString('utf8');
  const paragraphs = xml.split(/<w:p[ >]/).slice(1);
  const lines = [];

  for (const chunk of paragraphs) {
    const styleMatch = /<w:pStyle[^>]*w:val="([^"]+)"/.exec(chunk);
    const style = styleMatch ? styleMatch[1] : '';
    const isList = /<w:numPr>/.test(chunk);

    let text = '';
    const runs = chunk.split(/<w:r[ >]/).slice(1);
    for (const run of runs) {
      const texts = [...run.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => decodeXml(m[1]));
      if (!texts.length) continue;
      let value = texts.join('');
      const bold = /<w:b\s*\/>|<w:b\s+w:val="(?:1|true|on)"/.test(run);
      const italic = /<w:i\s*\/>|<w:i\s+w:val="(?:1|true|on)"/.test(run);
      if (bold) value = `**${value}**`;
      if (italic) value = `*${value}*`;
      text += value;
    }

    text = text.replace(/\s+/g, ' ').trim();
    if (!text) {
      lines.push('');
      continue;
    }

    const heading = HEADING_BY_STYLE[style];
    if (heading) {
      lines.push(`${heading} ${text}`);
    } else if (isList) {
      lines.push(`- ${text}`);
    } else {
      lines.push(text);
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

module.exports = { parseDocx };
