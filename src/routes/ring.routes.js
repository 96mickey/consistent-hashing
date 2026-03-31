/**
 * Ring routes.
 */

const express = require('express');
const ringController = require('../controllers/ring.controller');
const { asyncHandler } = require('../utils/asyncHandler');
const { requireShardIdle } = require('../middleware/requireShardIdle');

const router = express.Router();

router.use(requireShardIdle);

router.get('/', asyncHandler(ringController.getRingState));

module.exports = router;
