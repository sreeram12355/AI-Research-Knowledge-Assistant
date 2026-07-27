/**
 * EmbeddingService
 * ----------------
 * Uses @xenova/transformers to run a sentence-embedding model (default:
 * Xenova/all-MiniLM-L6-v2, 384 dimensions) fully locally via ONNX runtime.
 * No API key and no per-call cost; model weights are downloaded once from
 * the Hugging Face Hub on first use and cached under
 * node_modules/@xenova/transformers/.cache (or HF_HOME if set).
 *
 * NOTE: downloading the model requires outbound internet access to
 * huggingface.co the first time this runs. In fully offline / airgapped
 * environments, pre-download the model and point `env.localModelPath` at
 * it (see Xenova/transformers docs) or swap this service for an API-based
 * embedding provider (e.g. OpenAI text-embedding-3-small) behind the same
 * `embed` / `embedBatch` interface.
 */

const config = require('../config/config');
const logger = require('../utils/logger');

let pipelinePromise = null;

async function getEmbedder() {
  if (!pipelinePromise) {
    // Lazy import: @xenova/transformers is an ESM package.
    pipelinePromise = (async () => {
      const { pipeline, env } = await import('@xenova/transformers');
      env.allowLocalModels = true;
      logger.info(`Loading embedding model: ${config.embedding.model} (first run downloads weights)`);
      const extractor = await pipeline('feature-extraction', config.embedding.model);
      logger.info('Embedding model ready');
      return extractor;
    })();
  }
  return pipelinePromise;
}

/**
 * Embed a single piece of text.
 * @param {string} text
 * @returns {Promise<number[]>}
 */
async function embed(text) {
  const extractor = await getEmbedder();
  const output = await extractor(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

/**
 * Embed many texts. Processed sequentially in small batches to keep
 * memory bounded for large documents; @xenova/transformers pipelines are
 * not natively batched the way a GPU server would be, so this simply caps
 * concurrency rather than claiming a throughput guarantee.
 * @param {string[]} texts
 * @param {{batchSize?: number}} options
 * @returns {Promise<number[][]>}
 */
async function embedBatch(texts, { batchSize = 16 } = {}) {
  const extractor = await getEmbedder();
  const results = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const batchResults = await Promise.all(
      batch.map(async (t) => {
        const output = await extractor(t, { pooling: 'mean', normalize: true });
        return Array.from(output.data);
      })
    );
    results.push(...batchResults);
    logger.debug(`Embedded ${Math.min(i + batchSize, texts.length)}/${texts.length} chunks`);
  }
  return results;
}

module.exports = { embed, embedBatch };
