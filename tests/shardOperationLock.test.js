/**
 * Shard operation lock — used to block KV/ring/node list during redistribution.
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const {
  tryAcquireExclusive,
  releaseExclusive,
  isShardOperationActive,
} = require('../src/infra/shardOperationLock');

describe('shardOperationLock', () => {
  it('tryAcquireExclusive succeeds when idle', () => {
    assert.strictEqual(isShardOperationActive(), false);
    assert.strictEqual(tryAcquireExclusive(), true);
    assert.strictEqual(isShardOperationActive(), true);
    releaseExclusive();
    assert.strictEqual(isShardOperationActive(), false);
  });

  it('second tryAcquireExclusive fails until release', () => {
    assert.strictEqual(tryAcquireExclusive(), true);
    assert.strictEqual(tryAcquireExclusive(), false);
    releaseExclusive();
    assert.strictEqual(tryAcquireExclusive(), true);
    releaseExclusive();
  });

  it('releaseExclusive is idempotent for callers', () => {
    tryAcquireExclusive();
    releaseExclusive();
    releaseExclusive();
    assert.strictEqual(isShardOperationActive(), false);
  });
});
