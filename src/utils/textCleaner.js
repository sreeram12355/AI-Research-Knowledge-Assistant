/**
 * Cleans raw text extracted from a PDF page before chunking/embedding.
 * Handles the common artifacts pdf-parse produces:
 *  - hyphenated line-break words ("infor-\nmation" -> "information")
 *  - excessive whitespace / repeated blank lines
 *  - stray control characters
 *  - de-duplicated running headers/footers are NOT handled here (would
 *    need cross-page frequency analysis) - documented as a known
 *    limitation / future improvement.
 */
function cleanText(raw) {
  if (!raw) return '';
  let text = raw;

  // Remove null / control characters except newlines and tabs.
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

  // Rejoin hyphenated words split across a line break.
  text = text.replace(/([a-zA-Z])-\n([a-zA-Z])/g, '$1$2');

  // Collapse remaining single newlines (mid-sentence wraps) into spaces,
  // but preserve paragraph breaks (2+ newlines).
  text = text.replace(/([^\n])\n(?!\n)([^\n])/g, '$1 $2');

  // Normalize whitespace.
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.trim();

  return text;
}

module.exports = { cleanText };
