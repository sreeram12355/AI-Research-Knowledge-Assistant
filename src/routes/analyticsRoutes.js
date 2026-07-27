const express = require('express');
const documentStore = require('../store/documentStore');
const { vectorStore } = require('../services/documentProcessor');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const docs = documentStore.listDocuments();
    const analytics = documentStore.getAnalyticsBase();
    const vectorStats = await vectorStore.stats();

    const mostQueried = Object.entries(analytics.queriesPerDocument)
      .map(([documentId, count]) => ({
        documentId,
        documentName: documentStore.getDocument(documentId)?.name || documentId,
        count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    res.json({
      totalDocuments: docs.length,
      totalChunks: vectorStats.totalVectors,
      totalEmbeddings: vectorStats.totalVectors,
      totalQuestionsAnswered: analytics.totalQuestionsAnswered,
      mostQueriedDocuments: mostQueried,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
