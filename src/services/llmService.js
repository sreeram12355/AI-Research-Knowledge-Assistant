const { GoogleGenAI } = require('@google/genai');
const config = require('../config/config');
const logger = require('../utils/logger');

let client = null;
function getClient() {
  if (!config.gemini.apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not set. Add it to your .env file to enable answer generation.'
    );
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: config.gemini.apiKey });
  }
  return client;
}

/**
 * Rewrites a follow-up question into a standalone question using recent
 * conversation history, so pronouns like "its limitations" resolve to a
 * named document before retrieval runs. This is the standard
 * "condense question" pattern for conversational RAG.
 *
 * If there is no history, the original question is returned unchanged
 * (skips an API round-trip).
 *
 * @param {Array<{role: 'user'|'assistant', content: string}>} history
 * @param {string} question
 * @returns {Promise<string>}
 */
async function condenseQuestion(history, question) {
  if (!history || history.length === 0) return question;

  const ai = getClient();
  const historyText = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const prompt = `Given this conversation history:\n${historyText}\n\nRewrite the following follow-up question as a fully standalone question that replaces any pronouns or implicit references (e.g. "its", "that paper", "the second one") with the specific document name or topic they refer to. If the question is already standalone, return it unchanged. Respond with ONLY the rewritten question, nothing else.\n\nFollow-up question: "${question}"`;

  const response = await ai.models.generateContent({
    model: config.gemini.model,
    contents: prompt,
    config: { maxOutputTokens: 200 },
  });

  const text = response.text?.trim();
  return text || question;
}

/**
 * Generates a grounded answer from retrieved chunks only. Instructs the
 * model not to use outside knowledge and to say so explicitly when the
 * retrieved context is insufficient.
 *
 * @param {string} question
 * @param {Array<{documentName: string, pageNumber: number, text: string, score: number}>} retrievedChunks
 * @param {Array<{role: string, content: string}>} history
 * @returns {Promise<{answer: string, insufficientEvidence: boolean}>}
 */
async function generateAnswer(question, retrievedChunks, history = []) {
  const ai = getClient();

  const contextBlock = retrievedChunks
    .map(
      (c, i) =>
        `[Source ${i + 1} | Document: "${c.documentName}" | Page: ${c.pageNumber} | Relevance: ${c.score.toFixed(2)}]\n${c.text}`
    )
    .join('\n\n');

  const historyText = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const systemInstruction = `You are a research assistant that answers questions using ONLY the retrieved document excerpts provided below. Do not use outside knowledge, even if you know the answer.

Rules:
- Base your answer strictly on the provided sources.
- When you use information from a source, reference it inline like [Source 1], [Source 2], etc.
- If the retrieved excerpts do not contain enough information to answer the question, respond with exactly: "INSUFFICIENT_EVIDENCE: " followed by a brief explanation of what's missing. Do not guess.
- Be precise and concise.`;

  const userMessage = `${historyText ? `Conversation so far:\n${historyText}\n\n` : ''}Retrieved sources:\n${contextBlock}\n\nQuestion: ${question}`;

  const response = await ai.models.generateContent({
    model: config.gemini.model,
    contents: userMessage,
    config: { systemInstruction, maxOutputTokens: 1024 },
  });

  const answer = response.text?.trim() || '';
  const insufficientEvidence = answer.startsWith('INSUFFICIENT_EVIDENCE:');

  return { answer, insufficientEvidence };
}

module.exports = { condenseQuestion, generateAnswer, getClient };
