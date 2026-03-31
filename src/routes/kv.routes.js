/**
 * KV routes — validation → controller methods from app context.
 */

const express = require('express');
const kvController = require('../controllers/kv.controller');
const { asyncHandler } = require('../utils/asyncHandler');
const { requireShardIdle } = require('../middleware/requireShardIdle');
const { validateBody, validateParams } = require('../validation/validate');
const { kvCreateBody, kvKeyParam } = require('../validation/schemas/kv.schemas');

const router = express.Router();

router.use(requireShardIdle);

router.post('/', validateBody(kvCreateBody), asyncHandler(kvController.create));
router.get('/', asyncHandler(kvController.list));
router.get('/:key', validateParams(kvKeyParam), asyncHandler(kvController.getByKey));
router.delete('/:key', validateParams(kvKeyParam), asyncHandler(kvController.deleteByKey));

module.exports = router;
