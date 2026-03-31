/**
 * In-process exclusive lock while a cluster/shard operation runs (add/remove node + redistribution).
 * Blocks other API traffic via requireShardIdle middleware.
 *
 * Note: Single Node process only. For multiple app instances, use a distributed lock (e.g. Redis).
 */

let exclusiveHeld = false;

/**
 * @returns {boolean} true if this call acquired the lock
 */
function tryAcquireExclusive() {
  if (exclusiveHeld) return false;
  exclusiveHeld = true;
  return true;
}

function releaseExclusive() {
  exclusiveHeld = false;
}

function isShardOperationActive() {
  return exclusiveHeld;
}

module.exports = {
  tryAcquireExclusive,
  releaseExclusive,
  isShardOperationActive,
};
