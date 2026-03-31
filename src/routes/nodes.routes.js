/**
 * Nodes routes — validation → controller methods from app context.
 */

const express = require('express');
const nodesController = require('../controllers/nodes.controller');
const { asyncHandler } = require('../utils/asyncHandler');
const { requireShardIdle } = require('../middleware/requireShardIdle');
const { beginShardExclusive } = require('../middleware/beginShardExclusive');
const { validateBody, validateParams } = require('../validation/validate');
const { nodeAddBody, nodeIdParam } = require('../validation/schemas/nodes.schemas');

const router = express.Router();

router.get('/', requireShardIdle, asyncHandler(nodesController.listNodes));
router.post(
  '/',
  validateBody(nodeAddBody),
  beginShardExclusive,
  asyncHandler(nodesController.addNode)
);
router.delete(
  '/:nodeId',
  validateParams(nodeIdParam),
  beginShardExclusive,
  asyncHandler(nodesController.removeNode)
);

module.exports = router;
