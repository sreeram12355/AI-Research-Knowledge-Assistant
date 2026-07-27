const config = require('../config/config');
const logger = require('../utils/logger');
const { embed } = require('./embeddingService');
const { vectorStore } = require('./documentProcessor');
const { condenseQuestion, generateAnswer } = require('./llmService');
const documentStore = require('../store/documentStore');

/**
 * Answer a question using Retrieval-Augmented Generation.
 *
 * @param {{
 *   sessionId: string,
 *   question: string,
 *   documentIds?: string[]  // optional scope filter; if omitted, searches all documents
 * }} params
 */
async function askQuestion({ sessionId, question, documentIds = null }) {
  if (!question || !question.trim()) {
    throw new Error('question is required');
  }

  const conversation = documentStore.getConversation(sessionId);
  const history = conversation.messages.map((m) => ({ role: m.role, content: m.content }));

  // Step 1: resolve pronouns / implicit references using conversation memory.
  const standaloneQuestion = await safeCondense(history, question);

  // Fall back to the last-referenced documents if the caller didn't scope
  // the query explicitly - lets "what are its limitations?" stay scoped
  // to the paper just discussed even if retrieval alone would spread wide.
  const effectiveDocumentIds =
    documentIds && documentIds.length > 0
      ? documentIds
      : conversation.lastReferencedDocumentIds?.length
      ? conversation.lastReferencedDocumentIds
      : null;

  // Step 2: embed the (possibly rewritten) question.
  const queryVector = await embed(standaloneQuestion);

  // Step 3: retrieve.
  const results = await vectorStore.search(queryVector, {
    topK: config.retrieval.topK,
    documentIds: effectiveDocumentIds,
  });

  const relevant = results.filter((r) => r.score >= config.retrieval.minSimilarity);

  documentStore.appendMessage(sessionId, { role: 'user', content: question });

  if (relevant.length === 0) {
    const answer =
      "I couldn't find relevant information in the uploaded documents to answer this question. Try rephrasing, or upload a document that covers this topic.";
    documentStore.appendMessage(sessionId, { role: 'assistant', content: answer });
    return {
      answer,
      sufficientEvidence: false,
      sources: [],
      confidence: 0,
      standaloneQuestion,
    };
  }

  // Attach document names for citation display and LLM context.
  const chunksWithNames = relevant.map((r) => ({
    ...r,
    documentName: documentStore.getDocument(r.documentId)?.name || r.documentId,
  }));

  // Step 4: generate a grounded answer.
  const { answer, insufficientEvidence } = await generateAnswer(standaloneQuestion, chunksWithNames, history);

  const referencedDocumentIds = [...new Set(chunksWithNames.map((c) => c.documentId))];

  documentStore.appendMessage(sessionId, {
    role: 'assistant',
    content: answer,
    referencedDocumentIds,
  });
  documentStore.recordQuery(referencedDocumentIds);

  const confidence = Number(
    (chunksWithNames.reduce((sum, c) => sum + c.score, 0) / chunksWithNames.length).toFixed(3)
  );

  return {
    answer,
    sufficientEvidence: !insufficientEvidence,
    standaloneQuestion: standaloneQuestion !== question ? standaloneQuestion : undefined,
    confidence,
    sources: chunksWithNames.map((c) => ({
      documentId: c.documentId,
      documentName: c.documentName,
      pageNumber: c.pageNumber,
      relevanceScore: Number(c.score.toFixed(3)),
      excerpt: c.text.slice(0, 300) + (c.text.length > 300 ? '...' : ''),
    })),
  };
}

async function safeCondense(history, question) {
  try {
    return await condenseQuestion(history, question);
  } catch (err) {
    logger.warn(`Question condensing skipped: ${err.message}`);
    return question;
  }
}

module.exports = { askQuestion };
