/* Unicode fonts for every PDF Kiraya makes.
 * The PDF built-in fonts (Helvetica, Times) only know Western letters, so Hindi names, ₹ and many symbols came out
 * as gibberish and pushed lines off the page. Here those font names are pointed at Noto fonts, which have English,
 * Hindi (Devanagari) and ₹. Characters the fonts lack are swapped for plain text, or left out (emoji). */
'use strict';
const path = require('path');
const fontkit = require('fontkit');
const F = (n) => path.join(__dirname, '..', 'fonts', n);
const FONTS = {
  Helvetica: F('NotoSansDevanagari-Regular.ttf'), 'Helvetica-Bold': F('NotoSansDevanagari-Bold.ttf'),
  'Times-Roman': F('NotoSerifDevanagari-Regular.ttf'), 'Times-Bold': F('NotoSerifDevanagari-Bold.ttf'),
  R: F('NotoSerifDevanagari-Regular.ttf'), B: F('NotoSerifDevanagari-Bold.ttf'),
};
const SWAP = { '→': '->', '←': '<-', '½': '1/2', '¼': '1/4', '¾': '3/4', '✓': 'Yes', '✔': 'Yes', '✗': 'No', ' ': ' ' };
let glyphs = null;
function printable(t) {
  if (typeof t !== 'string') return t;
  if (!glyphs) glyphs = [fontkit.openSync(FONTS.Helvetica), fontkit.openSync(FONTS.R)];
  let out = '';
  for (const ch of t) {
    const cp = ch.codePointAt(0);
    if (ch === '\n' || ch === '‌' || ch === '‍' || glyphs.every((g) => g.hasGlyphForCodePoint(cp))) out += ch;
    else if (SWAP[ch]) out += SWAP[ch];
    else if (/\p{Extended_Pictographic}|️/u.test(ch)) continue;
    else out += '?';
  }
  return out;
}
/** Use on every new PDFDocument: registers the Unicode fonts and cleans all text written to it. */
function unicode(doc) {
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file);
  doc._fontFamilies = {}; doc._font = null; // forget the built-in Helvetica the document started with
  const text = doc.text.bind(doc); doc.text = (s, ...a) => text(printable(s), ...a);
  const width = doc.widthOfString.bind(doc); doc.widthOfString = (s, ...a) => width(printable(s), ...a);
  const height = doc.heightOfString.bind(doc); doc.heightOfString = (s, ...a) => height(printable(s), ...a);
  doc.font('Helvetica');
  return doc;
}
module.exports = { unicode, printable };
