/**
 * Key-value application service — CRUD orchestration.
 * Uses nodeSelector to resolve owner node; uses shardRepository for storage only.
 * No HTTP; cache (Redis) is optional and injected via side-effect module for simplicity.
 */

const { shardRepository } = require('../models');
const redis = require('../redis');

/**
 * @param {ReturnType<typeof import('../sharding/nodeSelector').createNodeSelector>} nodeSelector
 */
function createKvService(nodeSelector) {
  async function put(key, value) {
    const nodeId = nodeSelector.getOwnerForKey(key);
    if (!nodeId) {
      const err = new Error('No nodes in the ring');
      err.code = 'NO_NODES';
      throw err;
    }
    await shardRepository.ensureSchema(nodeId);
    await shardRepository.put(nodeId, key, value);
    if (redis.invalidateCache) await redis.invalidateCache(key);
    const assignment = nodeSelector.getAssignment(key);
    return {
      key,
      value,
      hash: assignment.hash,
      nodeId: assignment.nodeId,
    };
  }

  async function getByKey(key) {
    const cached = redis.getCached ? await redis.getCached(key) : null;
    if (cached) return { ...cached, _cached: true };

    const nodeId = nodeSelector.getOwnerForKey(key);
    if (!nodeId) {
      const err = new Error('No nodes in the ring');
      err.code = 'NO_NODES';
      throw err;
    }
    const row = await shardRepository.get(nodeId, key);
    if (!row) {
      const err = new Error('Key not found');
      err.code = 'NOT_FOUND';
      throw err;
    }
    const assignment = nodeSelector.getAssignment(key);
    const payload = {
      key: row.key,
      value: row.value,
      hash: assignment.hash,
      nodeId: assignment.nodeId,
      created_at: row.created_at,
    };
    if (redis.setCached) await redis.setCached(key, payload);
    return payload;
  }

  async function deleteByKey(key) {
    const nodeId = nodeSelector.getOwnerForKey(key);
    if (!nodeId) {
      const err = new Error('No nodes in the ring');
      err.code = 'NO_NODES';
      throw err;
    }
    const existed = await shardRepository.get(nodeId, key);
    if (!existed) {
      const err = new Error('Key not found');
      err.code = 'NOT_FOUND';
      throw err;
    }
    await shardRepository.del(nodeId, key);
    if (redis.invalidateCache) await redis.invalidateCache(key);
    return { deleted: key };
  }

  async function listAll() {
    const items = [];
    for (const nodeId of nodeSelector.listPhysicalNodes()) {
      try {
        const rows = await shardRepository.getAllFromNode(nodeId);
        for (const row of rows) {
          const assignment = nodeSelector.getAssignment(row.key);
          items.push({
            key: row.key,
            value: row.value,
            hash: assignment.hash,
            nodeId: assignment.nodeId,
            created_at: row.created_at,
          });
        }
      } catch (e) {
        console.warn('Failed to list from node', nodeId, e.message);
      }
    }
    items.sort((a, b) => (a.key < b.key ? -1 : 1));
    return { items };
  }

  return {
    put,
    getByKey,
    deleteByKey,
    listAll,
  };
}

module.exports = { createKvService };
