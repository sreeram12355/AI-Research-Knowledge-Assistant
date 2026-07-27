const express = require('express');
const controller = require('../controllers/qaController');

const router = express.Router();

router.post('/ask', controller.ask);

module.exports = router;
