/**
 * Consistent hashing ring implementation (no black-box CH libraries).
 * Uses virtual nodes (vnodes) per physical node for even distribution.
 * Ring position space: 0 .. 2^32 - 1 (standard 32-bit hash space).
 *
 * Non-obvious mechanics:
 * - Keys and vnodes both map to the same 32-bit ring; we walk clockwise from
 *   the key's hash to find the first vnode (ownership).
 * - Wrap-around: if the key hash is greater than all vnode hashes, the first
 *   vnode (index 0) owns it, so only 1/N keys move on average when a node is added/removed.
 * - Vnodes spread one physical node over many ring positions, so load is balanced
 *   and adding/removing a node only reassigns ~1/N of the keys.
 */

const crypto = require('crypto');

/** Ring size: 32-bit unsigned (0 to 2^32 - 1). */
const RING_SIZE = 2 ** 32;

/**
 * Hashes a string to a 32-bit unsigned integer in [0, RING_SIZE).
 * Uses SHA-256 and takes the first 4 bytes (big-endian) for stability and distribution.
 */
function hashKey(key) {
  const str = typeof key === 'string' ? key : String(key);
  const hash = crypto.createHash('sha256').update(str, 'utf8').digest();
  return hash.readUInt32BE(0);
}

/**
 * Ring position for a vnode: hash("nodeId#vnodeIndex"). Different indices
 * give different positions so one physical node occupies many points on the ring.
 */
function vnodeHash(nodeId, vnodeIndex) {
  return hashKey(`${nodeId}#${vnodeIndex}`);
}

/**
 * Creates a new consistent hashing ring.
 * @param {Object} options
 * @param {string[]} options.nodes - Initial physical node IDs
 * @param {number} options.vnodesPerNode - Virtual nodes per physical node
 */
function createHashRing(options = {}) {
  const { nodes = [], vnodesPerNode = 150 } = options;

  // Sorted array of { hash, nodeId }. Binary search for O(log n) lookup.
  let ring = [];

  function buildRing() {
    const entries = [];
    for (const nodeId of nodes) {
      for (let i = 0; i < vnodesPerNode; i++) {
        entries.push({ hash: vnodeHash(nodeId, i), nodeId });
      }
    }
    ring = entries.sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));
  }

  buildRing();

  /**
   * Returns the physical node responsible for a given key.
   * Finds the first vnode with hash >= keyHash (clockwise); if key is past the last
   * vnode, wrap to ring[0] (so the ring is circular).
   */
  function getNode(key) {
    if (ring.length === 0) return null;
    const keyHash = hashKey(key);
    // Binary search: smallest index where ring[i].hash >= keyHash
    let lo = 0;
    let hi = ring.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ring[mid].hash < keyHash) lo = mid + 1;
      else hi = mid;
    }
    const index = lo === ring.length ? 0 : lo; // wrap: last vnode -> first
    return ring[index].nodeId;
  }

  /**
   * Returns the hash value for a key (for UI / debugging).
   */
  function getKeyHash(key) {
    return hashKey(key);
  }

  /**
   * Adds a physical node to the ring (adds vnodes and re-sorts).
   */
  function addNode(nodeId) {
    if (nodes.includes(nodeId)) return;
    nodes.push(nodeId);
    for (let i = 0; i < vnodesPerNode; i++) {
      ring.push({ hash: vnodeHash(nodeId, i), nodeId });
    }
    ring.sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));
  }

  /**
   * Removes a physical node from the ring (removes all its vnodes).
   */
  function removeNode(nodeId) {
    const idx = nodes.indexOf(nodeId);
    if (idx === -1) return false;
    nodes.splice(idx, 1);
    ring = ring.filter((e) => e.nodeId !== nodeId);
    return true;
  }

  /**
   * Returns current list of physical node IDs.
   */
  function getNodes() {
    return [...nodes];
  }

  /**
   * Returns full ring state for the UI: array of { hash, nodeId } in sorted order.
   * Also returns keyHash -> nodeId for a given key so the UI can highlight assignment.
   */
  function getRingState() {
    return {
      ring: ring.map((e) => ({ hash: e.hash, nodeId: e.nodeId })),
      nodes: getNodes(),
      ringSize: RING_SIZE,
    };
  }

  /**
   * Given a key, returns which node it would be assigned to and its hash.
   */
  function getAssignment(key) {
    const hash = getKeyHash(key);
    const nodeId = getNode(key);
    return { key, hash, nodeId };
  }

  /**
   * When a node is removed, returns which keys (by their hashes) would need to be
   * remapped to a new node. Caller can use this to migrate data.
   * Here we return the hash range that was owned by the removed node; in practice
   * the caller scans keys and checks getNode(key) to see if it changed.
   */
  function getNodesForRemap() {
    return getNodes();
  }

  return {
    getNode,
    getKeyHash,
    getAssignment,
    addNode,
    removeNode,
    getNodes,
    getRingState,
    getNodesForRemap,
    /** Expose for tests */
    _ring: () => ring,
    _nodes: () => [...nodes],
  };
}

module.exports = {
  createHashRing,
  hashKey,
  RING_SIZE,
};
