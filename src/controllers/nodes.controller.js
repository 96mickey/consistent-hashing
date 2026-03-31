/**
 * Nodes controller — uses shared app context.
 */

const redis = require('../redis');
const { nodeSelector, nodeManagementService } = require('../appContext');

async function addNode(req, res) {
  const { nodeId } = req.body;

  if (redis.publishRingState) await redis.publishRingState(nodeSelector.getRingState());
  if (redis.publishRedistribution) await redis.publishRedistribution('start', { nodeId, action: 'add' });

  const { nodes, ring, migrated } = await nodeManagementService.addNodeAndRedistribute(nodeId);

  if (redis.publishRedistribution) await redis.publishRedistribution('end', { nodeId, action: 'add', migrated });
  if (redis.invalidateCache) await redis.invalidateCache();
  if (redis.publishRingState) await redis.publishRingState(ring);

  res.status(201).json({ nodes, ring, migrated });
}

async function removeNode(req, res) {
  const { nodeId } = req.params;

  if (redis.publishRedistribution) await redis.publishRedistribution('start', { nodeId, action: 'remove' });

  const result = await nodeManagementService.removeNodeAndRedistribute(nodeId);

  if (redis.publishRingState) await redis.publishRingState(result.ring);
  if (redis.publishRedistribution) await redis.publishRedistribution('end', { removed: nodeId, remapped: result.remapped });
  if (redis.invalidateCache) await redis.invalidateCache();

  res.json(result);
}

async function listNodes(req, res) {
  res.json({ nodes: nodeSelector.listPhysicalNodes() });
}

module.exports = {
  addNode,
  removeNode,
  listNodes,
};
