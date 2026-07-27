const { askQuestion } = require('../services/ragService');

async function ask(req, res, next) {
  try {
    const { sessionId, question, documentIds } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: 'sessionId is required to maintain conversation memory' });
    }
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }

    const result = await askQuestion({ sessionId, question, documentIds });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = { ask };
