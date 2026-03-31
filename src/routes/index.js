/**
 * API router — mounts route modules (each imports its own controller from app context).
 */

const express = require('express');
const kvRoutes = require('./kv.routes');
const nodesRoutes = require('./nodes.routes');
const ringRoutes = require('./ring.routes');
const { errorHandler } = require('../errors/errorHandler');

const router = express.Router();

router.use('/kv', kvRoutes);
router.use('/nodes', nodesRoutes);
router.use('/ring', ringRoutes);

router.use(errorHandler);

module.exports = router;
