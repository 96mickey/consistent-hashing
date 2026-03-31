/**
 * Node management service — add/remove nodes and run redistribution.
 * Uses nodeSelector for ownership; uses shardRepository (model) for I/O.
 */

const { shardRepository } = require('../models');
const { dropNodeSchema } = require('../db/schemaManager');

function createNodeManagementService(nodeSelector) {
  async function addNodeAndRedistribute(newNodeId) {
    if (nodeSelector.hasPhysicalNode(newNodeId)) {
      const err = new Error('Node already exists');
      err.code = 'NODE_EXISTS';
      throw err;
    }

    await shardRepository.ensureSchema(newNodeId);
    nodeSelector.addPhysicalNode(newNodeId);

    const migrated = [];
    const otherNodes = nodeSelector.listPhysicalNodes().filter((n) => n !== newNodeId);

    for (const fromNodeId of otherNodes) {
      let rows = [];
      try {
        rows = await shardRepository.getAllFromNode(fromNodeId);
      } catch {
        continue;
      }
      for (const row of rows) {
        if (nodeSelector.getOwnerForKey(row.key) !== newNodeId) continue;
        try {
          await shardRepository.put(newNodeId, row.key, row.value);
          await shardRepository.del(fromNodeId, row.key);
          migrated.push({ key: row.key, from: fromNodeId, to: newNodeId });
        } catch (e) {
          console.error('Migration failed for key', row.key, e.message);
        }
      }
    }

    return {
      nodes: nodeSelector.listPhysicalNodes(),
      ring: nodeSelector.getRingState(),
      migrated,
    };
  }

  async function removeNodeAndRedistribute(nodeId) {
    if (!nodeSelector.hasPhysicalNode(nodeId)) {
      const err = new Error('Node not found');
      err.code = 'NODE_NOT_FOUND';
      throw err;
    }
    if (nodeSelector.listPhysicalNodes().length <= 1) {
      const err = new Error('Cannot remove the last node');
      err.code = 'LAST_NODE';
      throw err;
    }

    let rows = [];
    try {
      rows = await shardRepository.getAllFromNode(nodeId);
    } catch (e) {
      console.warn('Node schema may not exist', e.message);
    }

    nodeSelector.removePhysicalNode(nodeId);

    const remapped = [];
    const failed = [];

    for (const row of rows) {
      const newNodeId = nodeSelector.getOwnerForKey(row.key);
      if (!newNodeId) {
        failed.push({ key: row.key, reason: 'NO_TARGET_NODE' });
        continue;
      }
      try {
        await shardRepository.put(newNodeId, row.key, row.value);
        remapped.push({ key: row.key, from: nodeId, to: newNodeId });
      } catch (e) {
        failed.push({ key: row.key, reason: e.message });
      }
    }

    if (failed.length > 0) {
      for (const m of remapped) {
        try {
          await shardRepository.del(m.to, m.key);
        } catch (e) {
          console.error('Compensating delete failed after partial remap', m.key, e.message);
        }
      }
      nodeSelector.addPhysicalNode(nodeId);
      const err = new Error(
        `Node removal aborted: ${failed.length} key(s) failed to remap; ring restored for "${nodeId}"`
      );
      err.code = 'REMAP_PARTIAL_FAILURE';
      err.details = { failed, remappedBeforeRollback: remapped.length };
      throw err;
    }

    try {
      await dropNodeSchema(nodeId);
    } catch (e) {
      console.warn('Drop schema failed', e.message);
    }

    return {
      removed: nodeId,
      nodes: nodeSelector.listPhysicalNodes(),
      remapped,
      ring: nodeSelector.getRingState(),
    };
  }

  return {
    addNodeAndRedistribute,
    removeNodeAndRedistribute,
  };
}

module.exports = { createNodeManagementService };
