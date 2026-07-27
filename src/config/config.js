require('dotenv').config();
const path = require('path');

const ROOT = path.resolve(__dirname, '../../');

function required(name, fallback) {
  const val = process.env[name] ?? fallback;
  if (val === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '4000', 10),

  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  },

  embedding: {
    model: process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2',
    dimensions: parseInt(process.env.EMBEDDING_DIMENSIONS || '384', 10),
  },

  chunking: {
    sizeTokens: parseInt(process.env.CHUNK_SIZE_TOKENS || '350', 10),
    overlapTokens: parseInt(process.env.CHUNK_OVERLAP_TOKENS || '60', 10),
  },

  retrieval: {
    topK: parseInt(process.env.TOP_K_RESULTS || '5', 10),
    minSimilarity: parseFloat(process.env.MIN_SIMILARITY_SCORE || '0.25'),
  },

  paths: {
    root: ROOT,
    uploadDir: path.join(ROOT, process.env.UPLOAD_DIR || 'data/uploads'),
    vectorIndexDir: path.join(ROOT, process.env.VECTOR_INDEX_DIR || 'data/vector-index'),
    dbFile: path.join(ROOT, process.env.DB_FILE || 'data/db/db.json'),
  },

  logLevel: process.env.LOG_LEVEL || 'info',
};

module.exports = config;
