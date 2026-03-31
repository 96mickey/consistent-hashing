/**
 * Application context — single place where the dependency graph is wired.
 *
 * Anywhere else in the app, use:
 *   const { ring, kvService, nodeSelector, nodeManagementService } = require('./appContext');
 */

const config = require('./config');
const { createHashRing } = require('./hashRing');
const { createAppServices } = require('./services');

const ring = createHashRing({
  nodes: [...config.initialNodes],
  vnodesPerNode: config.vnodesPerNode,
});

const { nodeSelector, kvService, nodeManagementService } = createAppServices(ring);

module.exports = {
  ring,
  nodeSelector,
  kvService,
  nodeManagementService,
};
