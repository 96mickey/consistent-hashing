/**
 * Service factories (used by appContext.js to build the live graph).
 *
 * At runtime, import wired instances from `../appContext` instead:
 *   const { kvService, nodeSelector, nodeManagementService, ring } = require('../appContext');
 */

const { createNodeSelector } = require('../sharding/nodeSelector');
const { createKvService } = require('./kvService');
const { createNodeManagementService } = require('./nodeManagement.service');

function createAppServices(ring) {
  const nodeSelector = createNodeSelector(ring);
  return {
    nodeSelector,
    kvService: createKvService(nodeSelector),
    nodeManagementService: createNodeManagementService(nodeSelector),
  };
}

module.exports = {
  createAppServices,
  createKvService,
  createNodeManagementService,
};
