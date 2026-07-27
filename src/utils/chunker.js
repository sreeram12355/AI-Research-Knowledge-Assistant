/**
 * Chunking strategy
 * ------------------
 * Design decision (documented for README / interview justification):
 *
 * 1. PAGE-BOUNDED: chunks never merge text across two PDF pages. Citations
 *    in this system must point to an exact page number, so mixing page 4
 *    and page 5 content into a single chunk would make citations ambiguous
 *    or wrong. Each page is processed independently.
 *
 * 2. SENTENCE-AWARE RECURSIVE SPLITTING: within a page, we don't cut text
 *    at a raw character offset (which can slice a sentence in half and hurt
 *    embedding quality). Instead we split the page into sentences, then
 *    greedily pack sentences into a chunk until we hit the token budget.
 *
 * 3. OVERLAP: consecutive chunks *within the same page* share a small
 *    trailing window of sentences (default ~60 tokens) so that an answer
 *    whose supporting sentence sits right at a chunk boundary is not lost
 *    from either chunk's embedding context.
 *
 * 4. TOKEN ESTIMATION: we approximate token count as words * 1.3 (a
 *    commonly used rule of thumb for English text with a BPE tokenizer)
 *    rather than pulling in a full tokenizer dependency, since exactness
 *    here only needs to be "close enough" to keep chunks inside the
 *    embedding model's context window (256 tokens for MiniLM).
 */

const SENTENCE_SPLIT_REGEX = /(?<=[.!?])\s+(?=[A-Z0-9"'\u2018\u201c])|\n{2,}/g;

function estimateTokens(text) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.ceil(words * 1.3);
}

function splitIntoSentences(text) {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  return cleaned
    .split(SENTENCE_SPLIT_REGEX)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Chunk a single page's text into overlapping, token-bounded chunks.
 * @param {string} text - raw text of the page
 * @param {number} pageNumber
 * @param {{sizeTokens: number, overlapTokens: number}} options
 * @returns {Array<{text: string, pageNumber: number, tokenCount: number}>}
 */
function chunkPageText(text, pageNumber, options) {
  const { sizeTokens, overlapTokens } = options;
  const sentences = splitIntoSentences(text);
  if (sentences.length === 0) return [];

  const chunks = [];
  let current = [];
  let currentTokens = 0;

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    const sentenceTokens = estimateTokens(sentence);

    // Single sentence bigger than the whole budget: hard-split by words.
    if (sentenceTokens > sizeTokens) {
      if (current.length) {
        chunks.push(finalizeChunk(current, pageNumber));
        current = [];
        currentTokens = 0;
      }
      const words = sentence.split(/\s+/);
      const wordsPerChunk = Math.max(1, Math.floor(sizeTokens / 1.3));
      for (let w = 0; w < words.length; w += wordsPerChunk) {
        const slice = words.slice(w, w + wordsPerChunk).join(' ');
        chunks.push(finalizeChunk([slice], pageNumber));
      }
      continue;
    }

    if (currentTokens + sentenceTokens > sizeTokens && current.length) {
      chunks.push(finalizeChunk(current, pageNumber));

      // Build overlap: carry trailing sentences worth ~overlapTokens
      const overlapSentences = [];
      let overlapCount = 0;
      for (let j = current.length - 1; j >= 0; j--) {
        const t = estimateTokens(current[j]);
        if (overlapCount + t > overlapTokens) break;
        overlapSentences.unshift(current[j]);
        overlapCount += t;
      }
      current = [...overlapSentences];
      currentTokens = overlapCount;
    }

    current.push(sentence);
    currentTokens += sentenceTokens;
  }

  if (current.length) {
    chunks.push(finalizeChunk(current, pageNumber));
  }

  return chunks;
}

function finalizeChunk(sentences, pageNumber) {
  const text = sentences.join(' ').trim();
  return { text, pageNumber, tokenCount: estimateTokens(text) };
}

/**
 * Chunk a full document.
 * @param {Array<{pageNumber: number, text: string}>} pages
 * @param {{sizeTokens: number, overlapTokens: number}} options
 * @returns {Array<{chunkIndex: number, text: string, pageNumber: number, tokenCount: number}>}
 */
function chunkDocument(pages, options) {
  const allChunks = [];
  let chunkIndex = 0;
  for (const page of pages) {
    const pageChunks = chunkPageText(page.text, page.pageNumber, options);
    for (const c of pageChunks) {
      allChunks.push({ chunkIndex: chunkIndex++, ...c });
    }
  }
  return allChunks;
}

module.exports = { chunkDocument, chunkPageText, splitIntoSentences, estimateTokens };
