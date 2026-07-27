/**
 * VectorStore
 * -----------
 * Design decision (documented for README / interview justification):
 *
 * The spec suggested FAISS or Chroma, both of which are Python-native.
 * The natural Node equivalent, `hnswlib-node`, requires compiling a native
 * addon via node-gyp, which makes the project fragile to set up (requires
 * build tools, Python, and internet access to Node.js headers) and is
 * overkill for the data volumes a document Q&A tool like this handles
 * (a few hundred to a few thousand chunks per organization's KB, not
 * millions of vectors).
 *
 * Instead this implements a flat, brute-force cosine-similarity index:
 * O(n) per query, held in memory, persisted to disk as JSON. For n in the
 * low tens of thousands this comfortably answers a query in single-digit
 * milliseconds and has zero native dependencies. The interface below
 * (`upsert`, `search`, `deleteByDocumentId`) is intentionally the same
 * shape an HNSW-backed store would expose, so swapping in a real ANN
 * index later (documented as a "Future Improvement") is a drop-in change.
 */

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

class VectorStore {
  constructor({ indexDir }) {
    this.indexDir = indexDir;
    this.indexFile = path.join(indexDir, 'index.json');
    /** @type {Array<{id: string, documentId: string, chunkIndex: number, pageNumber: number, text: string, vector: number[]}>} */
    this.vectors = [];
    this._loaded = false;
  }

  async load() {
    if (this._loaded) return;
    try {
      if (fs.existsSync(this.indexFile)) {
        const raw = fs.readFileSync(this.indexFile, 'utf-8');
        this.vectors = JSON.parse(raw);
        logger.info(`Vector store loaded: ${this.vectors.length} vectors`);
      } else {
        this.vectors = [];
      }
    } catch (err) {
      logger.error(`Failed to load vector store, starting empty: ${err.message}`);
      this.vectors = [];
    }
    this._loaded = true;
  }

  async persist() {
    fs.mkdirSync(this.indexDir, { recursive: true });
    fs.writeFileSync(this.indexFile, JSON.stringify(this.vectors), 'utf-8');
  }

  /**
   * Insert or replace vector entries. Each entry must include a unique `id`.
   * @param {Array<{id: string, documentId: string, chunkIndex: number, pageNumber: number, text: string, vector: number[]}>} entries
   */
  async upsert(entries) {
    await this.load();
    const byId = new Map(this.vectors.map((v) => [v.id, v]));
    for (const entry of entries) {
      byId.set(entry.id, entry);
    }
    this.vectors = Array.from(byId.values());
    await this.persist();
  }

  async deleteByDocumentId(documentId) {
    await this.load();
    const before = this.vectors.length;
    this.vectors = this.vectors.filter((v) => v.documentId !== documentId);
    await this.persist();
    return before - this.vectors.length;
  }

  /**
   * Cosine similarity search.
   * @param {number[]} queryVector
   * @param {{topK?: number, documentIds?: string[]}} options
   * @returns {Array<{id, documentId, chunkIndex, pageNumber, text, score}>}
   */
  async search(queryVector, { topK = 5, documentIds = null } = {}) {
    await this.load();
    let candidates = this.vectors;
    if (documentIds && documentIds.length > 0) {
      const allowed = new Set(documentIds);
      candidates = candidates.filter((v) => allowed.has(v.documentId));
    }

    const qNorm = norm(queryVector);
    const scored = candidates.map((v) => ({
      id: v.id,
      documentId: v.documentId,
      chunkIndex: v.chunkIndex,
      pageNumber: v.pageNumber,
      text: v.text,
      score: cosineSimilarity(queryVector, v.vector, qNorm),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  async stats() {
    await this.load();
    const docCounts = {};
    for (const v of this.vectors) {
      docCounts[v.documentId] = (docCounts[v.documentId] || 0) + 1;
    }
    return { totalVectors: this.vectors.length, byDocument: docCounts };
  }
}

function norm(vec) {
  return Math.sqrt(vec.reduce((sum, x) => sum + x * x, 0));
}

function cosineSimilarity(a, b, aNorm = null) {
  let dot = 0;
  let bNormSq = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    bNormSq += b[i] * b[i];
  }
  const denom = (aNorm ?? norm(a)) * Math.sqrt(bNormSq);
  return denom === 0 ? 0 : dot / denom;
}

module.exports = { VectorStore, cosineSimilarity };
