const express = require('express');
const upload = require('../middleware/upload');
const controller = require('../controllers/documentController');

const router = express.Router();

router.post('/', upload.array('files', 10), controller.uploadDocuments);
router.get('/', controller.listDocuments);
router.get('/:id', controller.getDocument);
router.delete('/:id', controller.deleteDocument);
router.post('/:id/reprocess', upload.array('files', 1), controller.reprocessDocument);

module.exports = router;
