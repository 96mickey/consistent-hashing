/**
 * Integration tests: API and DB. Requires PostgreSQL running and migrations applied.
 * Set DATABASE_URL or use default. Skips if DB is unavailable.
 */

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const { createHashRing } = require('../src/hashRing');
const kvStore = require('../src/db/kvStore');
const { sequelize } = require('../src/db/sequelize');
const { ensureNodeSchema } = require('../src/db/schemaManager');

const TEST_NODES = ['node_0', 'node_1', 'node_2'];

let lastDbErrorMessage = '';

async function dbAvailable() {
  try {
    await sequelize.query('SELECT 1');
    return true;
  } catch (e) {
    lastDbErrorMessage = e.message || String(e);
    return false;
  }
}

describe('Integration: DB and ring', () => {
  let ring;

  before(async () => {
    const ok = await dbAvailable();
    if (!ok) {
      console.error(
        '[integration tests] Skipping: database unreachable.',
        lastDbErrorMessage ? `(${lastDbErrorMessage})` : ''
      );
      return;
    }
    ring = createHashRing({ nodes: [...TEST_NODES], vnodesPerNode: 20 });
  });

  after(async () => {
    await sequelize.close();
  });

  it('ensureNodeSchema creates schema and table', async function () {
    if (!(await dbAvailable())) return this.skip();
    await ensureNodeSchema('node_0');
    const [rows] = await sequelize.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'node_0' AND table_name = 'kv'"
    );
    assert.strictEqual(rows.length, 1);
  });

  it('put and get store value on correct node', async function () {
    if (!(await dbAvailable())) return this.skip();
    const key = 'integration-test-' + Date.now();
    const value = 'test-value';
    const nodeId = ring.getNode(key);
    await kvStore.ensureNode(nodeId);
    await kvStore.put(nodeId, key, value);
    const row = await kvStore.get(nodeId, key);
    assert.ok(row);
    assert.strictEqual(row.key, key);
    assert.strictEqual(row.value, value);
    // Verify key hashes to same node
    assert.strictEqual(ring.getNode(key), nodeId);
  });

  it('duplicate key (upsert): second write overwrites', async function () {
    if (!(await dbAvailable())) return this.skip();
    const key = 'dup-key-' + Date.now();
    const nodeId = ring.getNode(key);
    await kvStore.ensureNode(nodeId);
    await kvStore.put(nodeId, key, 'first');
    await kvStore.put(nodeId, key, 'second');
    const row = await kvStore.get(nodeId, key);
    assert.strictEqual(row.value, 'second');
  });

  it('key lands on exactly one node (no duplicate across nodes)', async function () {
    if (!(await dbAvailable())) return this.skip();
    const key = 'single-node-key-' + Date.now();
    const nodeId = ring.getNode(key);
    await kvStore.ensureNode(nodeId);
    await kvStore.put(nodeId, key, 'v');
    for (const n of TEST_NODES) {
      const row = await kvStore.get(n, key);
      if (n === nodeId) assert.ok(row);
      else assert.strictEqual(row, null);
    }
  });

  it('getAllFromNode returns only that node keys', async function () {
    if (!(await dbAvailable())) return this.skip();
    const prefix = 'all-from-node-' + Date.now();
    const nodeId = ring.getNode(prefix);
    await kvStore.ensureNode(nodeId);
    await kvStore.put(nodeId, prefix + '-1', 'a');
    await kvStore.put(nodeId, prefix + '-2', 'b');
    const rows = await kvStore.getAllFromNode(nodeId);
    const ours = rows.filter((r) => r.key.startsWith(prefix));
    assert.strictEqual(ours.length, 2);
  });

  it('data lands in correct PostgreSQL schema (node-specific)', async function () {
    if (!(await dbAvailable())) return this.skip();
    const key = 'schema-check-' + Date.now();
    const nodeId = ring.getNode(key);
    await kvStore.ensureNode(nodeId);
    await kvStore.put(nodeId, key, 'val');
    const [rows] = await sequelize.query(
      `SELECT key FROM "${nodeId.replace(/"/g, '""')}".kv WHERE key = $1`,
      { bind: [key] }
    );
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].key, key);
  });
});

describe('Integration: API redistribution', () => {
  let app;
  let ring;

  before(async () => {
    const ok = await dbAvailable();
    if (!ok) return;
    const mod = require('../src/index');
    app = mod.app;
    ring = mod.ring;
  });

  after(async () => {
    await require('../src/db/sequelize').sequelize.close();
  });

  it('add node returns migrated array and keys remain consistent', async function () {
    if (!(await dbAvailable())) return this.skip();
    const supertest = require('supertest');
    const base = 'redist-api-' + Date.now();
    await supertest(app).post('/api/kv').send({ key: base + '-1', value: 'a' }).expect(201);
    await supertest(app).post('/api/kv').send({ key: base + '-2', value: 'b' }).expect(201);

    const res = await supertest(app).post('/api/nodes').send({ nodeId: 'node_3' }).expect(201);
    assert.ok(Array.isArray(res.body.migrated));
    assert.ok(Array.isArray(res.body.nodes));
    assert.ok(res.body.nodes.includes('node_3'));

    const list = await supertest(app).get('/api/kv').expect(200);
    const items = list.body.items || [];
    const found1 = items.find((i) => i.key === base + '-1');
    const found2 = items.find((i) => i.key === base + '-2');
    assert.ok(found1, 'key 1 still present after add node');
    assert.ok(found2, 'key 2 still present after add node');
  });

  it('remove node returns remapped array', async function () {
    if (!(await dbAvailable())) return this.skip();
    const supertest = require('supertest');
    const nodesRes = await supertest(app).get('/api/nodes').expect(200);
    const nodes = nodesRes.body.nodes || [];
    if (nodes.length <= 1) return this.skip();
    const toRemove = nodes.includes('node_3') ? 'node_3' : nodes[nodes.length - 1];
    const res = await supertest(app).delete('/api/nodes/' + encodeURIComponent(toRemove)).expect(200);
    assert.ok(Array.isArray(res.body.remapped));
    assert.strictEqual(res.body.removed, toRemove);
  });
});
