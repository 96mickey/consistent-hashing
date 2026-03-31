/**
 * Unit tests for the consistent hashing ring (key-to-node, vnodes, add/remove).
 */

const { describe, it } = require('node:test');
const assert = require('node:assert');
const { createHashRing, hashKey, RING_SIZE } = require('../src/hashRing');

describe('hashKey', () => {
  it('returns a number in [0, RING_SIZE)', () => {
    const h = hashKey('foo');
    assert.strictEqual(typeof h, 'number');
    assert.ok(h >= 0);
    assert.ok(h < RING_SIZE);
  });

  it('is deterministic for same input', () => {
    assert.strictEqual(hashKey('a'), hashKey('a'));
    assert.strictEqual(hashKey('hello'), hashKey('hello'));
  });

  it('differs for different inputs (with high probability)', () => {
    assert.notStrictEqual(hashKey('a'), hashKey('b'));
    assert.notStrictEqual(hashKey('user:1'), hashKey('user:2'));
  });
});

describe('createHashRing', () => {
  it('assigns every key to exactly one node', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2', 'n3'], vnodesPerNode: 10 });
    for (const key of ['a', 'b', 'x', 'user:1', '']) {
      const node = ring.getNode(key);
      assert.ok(['n1', 'n2', 'n3'].includes(node), `key "${key}" got node ${node}`);
    }
  });

  it('same key always maps to same node', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2'], vnodesPerNode: 20 });
    const key = 'consistent';
    const node1 = ring.getNode(key);
    const node2 = ring.getNode(key);
    assert.strictEqual(node1, node2);
  });

  it('getAssignment returns hash and nodeId', () => {
    const ring = createHashRing({ nodes: ['n1'], vnodesPerNode: 5 });
    const a = ring.getAssignment('foo');
    assert.strictEqual(a.key, 'foo');
    assert.strictEqual(typeof a.hash, 'number');
    assert.ok(a.hash >= 0 && a.hash < RING_SIZE);
    assert.strictEqual(a.nodeId, 'n1');
  });

  it('getNodes returns current nodes', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2'], vnodesPerNode: 10 });
    assert.deepStrictEqual(ring.getNodes(), ['n1', 'n2']);
  });

  it('addNode adds a new node and ring grows', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2'], vnodesPerNode: 10 });
    assert.strictEqual(ring.getNodes().length, 2);
    ring.addNode('n3');
    assert.deepStrictEqual(ring.getNodes(), ['n1', 'n2', 'n3']);
    const node = ring.getNode('somekey');
    assert.ok(['n1', 'n2', 'n3'].includes(node));
  });

  it('addNode is idempotent (does not duplicate)', () => {
    const ring = createHashRing({ nodes: ['n1'], vnodesPerNode: 5 });
    ring.addNode('n1');
    assert.strictEqual(ring.getNodes().length, 1);
  });

  it('removeNode removes node and returns true', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2', 'n3'], vnodesPerNode: 10 });
    const r = ring.removeNode('n2');
    assert.strictEqual(r, true);
    assert.deepStrictEqual(ring.getNodes(), ['n1', 'n3']);
    const node = ring.getNode('anykey');
    assert.ok(node === 'n1' || node === 'n3');
  });

  it('removeNode on unknown node returns false', () => {
    const ring = createHashRing({ nodes: ['n1'], vnodesPerNode: 5 });
    const r = ring.removeNode('n99');
    assert.strictEqual(r, false);
    assert.deepStrictEqual(ring.getNodes(), ['n1']);
  });

  it('after removeNode, keys that were on removed node remap to others', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2', 'n3'], vnodesPerNode: 100 });
    const key = 'remap-test-key';
    const nodeBefore = ring.getNode(key);
    ring.removeNode(nodeBefore);
    const nodeAfter = ring.getNode(key);
    assert.notStrictEqual(nodeAfter, nodeBefore);
    assert.ok(['n1', 'n2', 'n3'].includes(nodeAfter));
  });

  it('getRingState returns ring array and nodes', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2'], vnodesPerNode: 3 });
    const state = ring.getRingState();
    assert.ok(Array.isArray(state.ring));
    assert.strictEqual(state.ring.length, 6); // 2 nodes * 3 vnodes
    assert.deepStrictEqual(state.nodes, ['n1', 'n2']);
    assert.strictEqual(state.ringSize, RING_SIZE);
    const sorted = state.ring.slice().sort((a, b) => a.hash - b.hash);
    assert.deepStrictEqual(state.ring, sorted);
  });

  it('empty ring returns null for getNode', () => {
    const ring = createHashRing({ nodes: [], vnodesPerNode: 10 });
    assert.strictEqual(ring.getNode('any'), null);
  });

  it('single node: every key maps to that node', () => {
    const ring = createHashRing({ nodes: ['n1'], vnodesPerNode: 10 });
    for (const key of ['a', 'b', 'z', 'user:1']) {
      assert.strictEqual(ring.getNode(key), 'n1');
    }
  });

  it('vnodes distribute keys across nodes (no single node gets all)', () => {
    const ring = createHashRing({ nodes: ['n1', 'n2', 'n3'], vnodesPerNode: 50 });
    const counts = { n1: 0, n2: 0, n3: 0 };
    for (let i = 0; i < 300; i++) {
      const node = ring.getNode(`key-${i}`);
      counts[node]++;
    }
    // Each node should get a reasonable share (roughly 1/3 each)
    assert.ok(counts.n1 >= 50 && counts.n1 <= 200);
    assert.ok(counts.n2 >= 50 && counts.n2 <= 200);
    assert.ok(counts.n3 >= 50 && counts.n3 <= 200);
  });
});
