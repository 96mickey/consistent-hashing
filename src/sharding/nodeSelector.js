/**
 * Node selector — consistent hashing only. No HTTP, no database.
 * Answers: which physical node owns this key? What is the ring topology?
 *
 * Wraps the hash ring module so business and persistence layers never import
 * hashRing.js directly if you prefer a single boundary.
 */

/** @param {object} ring - instance from createHashRing() */
function createNodeSelector(ring) {
  return {
    /** @returns {string|null} */
    getOwnerForKey(key) {
      return ring.getNode(key);
    },

    getAssignment(key) {
      return ring.getAssignment(key);
    },

    /** @returns {string[]} */
    listPhysicalNodes() {
      return ring.getNodes();
    },

    /** @returns {boolean} */
    hasPhysicalNode(nodeId) {
      return ring.getNodes().includes(nodeId);
    },

    addPhysicalNode(nodeId) {
      ring.addNode(nodeId);
    },

    removePhysicalNode(nodeId) {
      return ring.removeNode(nodeId);
    },

    getRingState() {
      return ring.getRingState();
    },

    /** Expose ring for tests / advanced use only */
    _ring: ring,
  };
}

module.exports = { createNodeSelector };
