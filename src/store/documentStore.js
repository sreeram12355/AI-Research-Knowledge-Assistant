const path = require('path');
const fs = require('fs');
const config = require('../config/config');

/**
 * Lightweight JSON-file metadata store (lowdb v1-style API implemented by
 * hand to avoid ESM/CJS interop headaches with recent lowdb versions).
 * Holds: documents, conversations (for memory), and query analytics.
 * The actual chunk vectors live in VectorStore, not here - this only
 * stores document-level metadata plus lightweight per-chunk records
 * needed for citation display (text + page number), keyed by chunk id.
 */

const DEFAULT_DATA = {
  documents: [],       // { id, name, uploadTimestamp, totalPages, totalChunks, status, category, categoryConfidence }
  conversations: {},   // sessionId -> { messages: [{role, content, referencedDocumentIds, timestamp}] }
  analytics: {
    totalQuestionsAnswered: 0,
    queriesPerDocument: {}, // documentId -> count
  },
};

class DocumentStore {
  constructor(dbFile = config.paths.dbFile) {
    this.dbFile = dbFile;
    this.data = null;
  }

  _load() {
    if (this.data) return;
    fs.mkdirSync(path.dirname(this.dbFile), { recursive: true });
    if (fs.existsSync(this.dbFile)) {
      try {
        this.data = JSON.parse(fs.readFileSync(this.dbFile, 'utf-8'));
      } catch {
        this.data = structuredClone(DEFAULT_DATA);
      }
    } else {
      this.data = structuredClone(DEFAULT_DATA);
    }
    // Backfill any new top-level keys for forward-compat.
    this.data = { ...structuredClone(DEFAULT_DATA), ...this.data };
  }

  _save() {
    fs.writeFileSync(this.dbFile, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  // ---- Documents ----
  addDocument(doc) {
    this._load();
    this.data.documents.push(doc);
    this._save();
    return doc;
  }

  updateDocument(id, patch) {
    this._load();
    const doc = this.data.documents.find((d) => d.id === id);
    if (!doc) return null;
    Object.assign(doc, patch);
    this._save();
    return doc;
  }

  getDocument(id) {
    this._load();
    return this.data.documents.find((d) => d.id === id) || null;
  }

  listDocuments() {
    this._load();
    return this.data.documents;
  }

  deleteDocument(id) {
    this._load();
    const before = this.data.documents.length;
    this.data.documents = this.data.documents.filter((d) => d.id !== id);
    this._save();
    return before !== this.data.documents.length;
  }

  // ---- Conversations (memory) ----
  getConversation(sessionId) {
    this._load();
    if (!this.data.conversations[sessionId]) {
      this.data.conversations[sessionId] = { messages: [], lastReferencedDocumentIds: [] };
      this._save();
    }
    return this.data.conversations[sessionId];
  }

  appendMessage(sessionId, message) {
    this._load();
    const convo = this.getConversation(sessionId);
    convo.messages.push({ ...message, timestamp: new Date().toISOString() });
    if (message.referencedDocumentIds?.length) {
      convo.lastReferencedDocumentIds = message.referencedDocumentIds;
    }
    // Cap history to last 30 messages to bound prompt size.
    if (convo.messages.length > 30) {
      convo.messages = convo.messages.slice(-30);
    }
    this._save();
    return convo;
  }

  // ---- Analytics ----
  recordQuery(documentIds = []) {
    this._load();
    this.data.analytics.totalQuestionsAnswered += 1;
    for (const id of documentIds) {
      this.data.analytics.queriesPerDocument[id] = (this.data.analytics.queriesPerDocument[id] || 0) + 1;
    }
    this._save();
  }

  getAnalyticsBase() {
    this._load();
    return structuredClone(this.data.analytics);
  }
}

module.exports = new DocumentStore();
