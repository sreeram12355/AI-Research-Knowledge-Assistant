const fs = require('fs');
const { PDFParse } = require('pdf-parse');
const { v4: uuidv4 } = require('uuid');

const config = require('../config/config');
const logger = require('../utils/logger');
const { cleanText } = require('../utils/textCleaner');
const { chunkDocument } = require('../utils/chunker');
const { embedBatch } = require('./embeddingService');
const { VectorStore } = require('./vectorStore');
const documentStore = require('../store/documentStore');

const vectorStore = new VectorStore({ indexDir: config.paths.vectorIndexDir });

/**
 * Extract text per page from a PDF buffer.
 * pdf-parse v2's PDFParse#getText() already returns per-page text via
 * `result.pages` (each `{ text, num }`), so no manual page-render hook
 * is needed here (unlike pdf-parse v1).
 * @param {Buffer} buffer
 * @returns {Promise<{pages: Array<{pageNumber: number, text: string}>, totalPages: number}>}
 */
async function extractPages(buffer) {
  const parser = new PDFParse({ data: buffer });
  let result;
  try {
    result = await parser.getText();
  } finally {
    await parser.destroy();
  }

  const pages = result.pages.map((p) => ({
    pageNumber: p.num,
    text: cleanText(p.text),
  }));

  return { pages, totalPages: result.total ?? pages.length };
}

/**
 * Full ingestion pipeline for one uploaded PDF.
 * @param {{ buffer: Buffer, originalName: string, documentId?: string }} file
 * @returns {Promise<object>} the stored document metadata record
 */
async function processDocument({ buffer, originalName, documentId = uuidv4() }) {

  const doc = documentStore.addDocument({
    id: documentId,
    name: originalName,
    uploadTimestamp: new Date().toISOString(),
    totalPages: 0,
    totalChunks: 0,
    status: 'processing',
    category: null,
    categoryConfidence: null,
  });

  try {
    logger.info(`[${documentId}] Extracting text from "${originalName}"`);
    const { pages, totalPages } = await extractPages(buffer);

    logger.info(`[${documentId}] Chunking ${totalPages} pages`);
    const chunks = chunkDocument(pages, {
      sizeTokens: config.chunking.sizeTokens,
      overlapTokens: config.chunking.overlapTokens,
    });

    if (chunks.length === 0) {
      throw new Error('No extractable text found in document (scanned/image-only PDFs need OCR, not yet supported).');
    }

    logger.info(`[${documentId}] Embedding ${chunks.length} chunks`);
    const vectors = await embedBatch(chunks.map((c) => c.text));

    const entries = chunks.map((c, i) => ({
      id: `${documentId}:${c.chunkIndex}`,
      documentId,
      chunkIndex: c.chunkIndex,
      pageNumber: c.pageNumber,
      text: c.text,
      vector: vectors[i],
    }));

    logger.info(`[${documentId}] Indexing ${entries.length} vectors`);
    await vectorStore.upsert(entries);

    const updated = documentStore.updateDocument(documentId, {
      totalPages,
      totalChunks: chunks.length,
      status: 'processed',
    });

    logger.info(`[${documentId}] Processing complete`);
    return updated;
  } catch (err) {
    logger.error(`[${documentId}] Processing failed: ${err.message}`);
    documentStore.updateDocument(documentId, { status: 'failed', error: err.message });
    throw err;
  }
}

async function reprocessDocument(documentId, { buffer, originalName }) {
  const existing = documentStore.getDocument(documentId);
  await vectorStore.deleteByDocumentId(documentId);
  documentStore.deleteDocument(documentId);
  return processDocument({
    buffer,
    originalName: originalName || existing?.name || `reprocessed-${documentId}.pdf`,
    documentId, // keep the same ID so existing references/URLs stay valid
  });
}

async function deleteDocument(documentId) {
  const removed = await vectorStore.deleteByDocumentId(documentId);
  const existed = documentStore.deleteDocument(documentId);
  return { existed, vectorsRemoved: removed };
}

module.exports = {
  extractPages,
  processDocument,
  reprocessDocument,
  deleteDocument,
  vectorStore,
};
