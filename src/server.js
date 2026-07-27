const config = require('./config/config');
const logger = require('./utils/logger');
const app = require('./app');

app.listen(config.port, () => {
  logger.info(`RAG Research Assistant API listening on port ${config.port} (${config.env})`);
  if (!config.gemini.apiKey) {
    logger.warn('GEMINI_API_KEY is not set - /api/qa/ask will fail until it is configured in .env');
  }
});
