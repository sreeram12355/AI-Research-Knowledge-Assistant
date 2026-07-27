const documentProcessor = require('../services/documentProcessor');
const documentStore = require('../store/documentStore');
const logger = require('../utils/logger');

async function uploadDocuments(req, res, next) {
  try {
    const files = req.files;
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded. Send one or more PDFs under field "files".' });
    }

    const results = [];
    for (const file of files) {
      try {
        const doc = await documentProcessor.processDocument({
          buffer: file.buffer,
          originalName: file.originalname,
        });
        results.push({ status: 'ok', document: doc });
      } catch (err) {
        results.push({ status: 'error', fileName: file.originalname, error: err.message });
      }
    }

    const anyFailed = results.some((r) => r.status === 'error');
    res.status(anyFailed ? 207 : 201).json({ results });
  } catch (err) {
    next(err);
  }
}

function listDocuments(req, res, next) {
  try {
    res.json({ documents: documentStore.listDocuments() });
  } catch (err) {
    next(err);
  }
}

function getDocument(req, res, next) {
  try {
    const doc = documentStore.getDocument(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json({ document: doc });
  } catch (err) {
    next(err);
  }
}

async function deleteDocument(req, res, next) {
  try {
    const result = await documentProcessor.deleteDocument(req.params.id);
    if (!result.existed) return res.status(404).json({ error: 'Document not found' });
    res.json({ deleted: true, vectorsRemoved: result.vectorsRemoved });
  } catch (err) {
    next(err);
  }
}

async function reprocessDocument(req, res, next) {
  try {
    const existing = documentStore.getDocument(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Document not found' });

    const file = req.files?.[0];
    if (!file) {
      return res.status(400).json({ error: 'Reprocessing requires re-uploading the file under field "files".' });
    }

    const doc = await documentProcessor.reprocessDocument(req.params.id, {
      buffer: file.buffer,
      originalName: file.originalname || existing.name,
    });
    res.json({ document: doc });
  } catch (err) {
    next(err);
  }
}

module.exports = { uploadDocuments, listDocuments, getDocument, deleteDocument, reprocessDocument };
