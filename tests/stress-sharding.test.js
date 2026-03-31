/**
 * Stress / sharding scenarios (requires PostgreSQL + migrations).
 *
 * Env:
 *   STRESS_USER_COUNT   — users/keys for test 1 & test 3 pre-seed (default: 10000). Use 1000000 for full runs.
 *   STRESS_CONCURRENCY  — parallel writers for kvService bulk (default: 64)
 *   STRESS_TEST2_USERS  — keys for add-node migration report test (default: min(5000, STRESS_USER_COUNT))
 *   STRESS_HTTP_WORKERS — concurrent HTTP posters during node delete (default: 32)
 *   RUN_STRESS          — must be "1" to run this file (skipped in default `npm test`)
 *
 * Run full 1M profile (long):
 *   npm run test:stress
 *   # or:
 *   RUN_STRESS=1 STRESS_USER_COUNT=1000000 STRESS_CONCURRENCY=128 node --test tests/stress-sharding.test.js
 */

const http = require('http');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { sequelize } = require('../src/db/sequelize');
const shardRepository = require('../src/models/shard.repository');

/** Last DB error for clearer skip messages (set in dbAvailable catch). */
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

function quoteIdent(id) {
  return `"${String(id).replace(/"/g, '""')}"`;
}

function stressCount() {
  return Math.max(1, parseInt(process.env.STRESS_USER_COUNT || '10000', 10));
}

function stressConcurrency() {
  return Math.max(1, parseInt(process.env.STRESS_CONCURRENCY || '64', 10));
}

function test2Users() {
  const cap = stressCount();
  const env = process.env.STRESS_TEST2_USERS;
  if (env != null && env !== '') return Math.min(cap, Math.max(1, parseInt(env, 10)));
  return Math.min(5000, cap);
}

function httpWorkers() {
  return Math.max(4, parseInt(process.env.STRESS_HTTP_WORKERS || '32', 10));
}

/** Run fn(0)..fn(total-1) with at most `concurrency` in flight. */
async function runPool(total, concurrency, fn) {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, total) }, async () => {
    while (true) {
      const i = next++;
      if (i >= total) break;
      await fn(i);
    }
  });
  await Promise.all(workers);
}

async function countKeysWithPrefix(nodeIds, prefix) {
  const pattern = `${prefix}%`;
  const out = {};
  let sum = 0;
  for (const nodeId of nodeIds) {
    const [rows] = await sequelize.query(
      `SELECT COUNT(*)::int AS c FROM ${quoteIdent(nodeId)}.kv WHERE key LIKE $1`,
      { bind: [pattern] }
    );
    const c = rows[0].c;
    out[nodeId] = c;
    sum += c;
  }
  return { byNode: out, sum };
}

async function deleteKeysWithPrefix(nodeIds, prefix) {
  const pattern = `${prefix}%`;
  for (const nodeId of nodeIds) {
    await sequelize.query(`DELETE FROM ${quoteIdent(nodeId)}.kv WHERE key LIKE $1`, {
      bind: [pattern],
    });
  }
}

function pickTimeoutMs() {
  const n = stressCount();
  if (n >= 500_000) return 3_600_000;
  if (n >= 100_000) return 1_800_000;
  if (n >= 20_000) return 600_000;
  return 300_000;
}

/** Superagent: allow long-running POST/DELETE /nodes (redistribution) before first byte / full body. */
function superagentNodeOpTimeout() {
  const ms = pickTimeoutMs();
  return { deadline: ms, response: ms };
}

const skipFile = process.env.RUN_STRESS !== '1';

describe('Stress: sharding & redistribution', { skip: skipFile }, () => {
  let app;
  /**
   * Single listening server for Supertest. Passing `app` (Connect handler) makes the first
   * completed `Test` call `server.close()` and kills in-flight concurrent requests (ECONNRESET).
   * Passing an already-listening `http.Server` avoids per-request close. `request.agent` avoids
   * spawning a new server per call (port exhaustion / ETIMEDOUT).
   */
  let testHttpServer;
  let httpAgent;
  let nodeSelector;
  let kvService;

  before(async function () {
    if (!(await dbAvailable())) {
      console.error(
        '[stress tests] Skipping: database unreachable.',
        lastDbErrorMessage ? `(${lastDbErrorMessage})` : ''
      );
      return;
    }
    const mod = require('../src/index');
    app = mod.app;
    testHttpServer = http.createServer(app);
    await new Promise((resolve, reject) => {
      testHttpServer.listen(0, (err) => (err ? reject(err) : resolve()));
    });
    httpAgent = request.agent(testHttpServer);
    const ctx = require('../src/appContext');
    nodeSelector = ctx.nodeSelector;
    kvService = ctx.kvService;
  });

  after(async () => {
    if (testHttpServer && testHttpServer.listening) {
      await new Promise((resolve) => {
        testHttpServer.close(() => resolve());
      });
    }
    if (!(await dbAvailable())) return;
    await sequelize.close().catch(() => {});
  });

  it(
    'test 1: bulk unique users, concurrency, correct shard placement',
    { timeout: pickTimeoutMs() },
    async function () {
      if (!(await dbAvailable())) return this.skip();

      const total = stressCount();
      const conc = stressConcurrency();
      const prefix = `su1-${Date.now()}-`;

      const nodesBefore = [...nodeSelector.listPhysicalNodes()];
      for (const n of nodesBefore) await shardRepository.ensureSchema(n);

      await deleteKeysWithPrefix(nodesBefore, prefix);

      const t0 = Date.now();
      await runPool(total, conc, async (i) => {
        const key = `${prefix}${i}`;
        const value = JSON.stringify({ i, u: `user-${i}` });
        await kvService.put(key, value);
      });
      const insertMs = Date.now() - t0;

      const { byNode, sum } = await countKeysWithPrefix(nodesBefore, prefix);
      assert.strictEqual(
        sum,
        total,
        `Expected ${total} rows with prefix, got ${sum} (byNode=${JSON.stringify(byNode)})`
      );

      const sample = Math.min(800, total);
      const step = total <= sample ? 1 : Math.floor(total / sample);
      for (let i = 0; i < total; i += step) {
        const key = `${prefix}${i}`;
        const expected = nodeSelector.getOwnerForKey(key);
        assert.ok(expected, 'owner must exist');
        let foundOn = null;
        for (const n of nodeSelector.listPhysicalNodes()) {
          const row = await shardRepository.get(n, key);
          if (row) {
            foundOn = n;
            break;
          }
        }
        assert.strictEqual(
          foundOn,
          expected,
          `Key ${key} stored on ${foundOn}, ring says ${expected}`
        );
      }

      const counts = Object.values(byNode);
      const max = Math.max(...counts);
      const min = Math.min(...counts);
      const ratio = min === 0 ? Infinity : max / min;
      assert.ok(
        ratio < 4.0,
        `Very uneven distribution max/min=${ratio} (byNode=${JSON.stringify(byNode)}) — check vnodes/config`
      );

      console.log(
        `[stress test 1] inserted=${total} concurrency=${conc} insertMs=${insertMs} byNode=${JSON.stringify(byNode)} max/min=${ratio.toFixed(3)}`
      );

      await deleteKeysWithPrefix(nodesBefore, prefix);
    }
  );

  it(
    'test 2: add node — redistribution report matches ring ownership',
    { timeout: 600_000 },
    async function () {
      if (!(await dbAvailable())) return this.skip();

      const nUsers = test2Users();
      const prefix = `su2-${Date.now()}-`;
      const newNodeId = `stressAdd${Date.now() % 1_000_000}`;

      const nodesBefore = [...nodeSelector.listPhysicalNodes()];
      for (const n of nodesBefore) await shardRepository.ensureSchema(n);
      await deleteKeysWithPrefix(nodesBefore, prefix);

      await runPool(nUsers, stressConcurrency(), async (i) => {
        await kvService.put(`${prefix}${i}`, JSON.stringify({ i }));
      });

      const res = await httpAgent
        .post('/api/nodes')
        .timeout(superagentNodeOpTimeout())
        .send({ nodeId: newNodeId })
        .expect(201);
      const { migrated, nodes } = res.body;
      assert.ok(Array.isArray(migrated));
      assert.ok(nodes.includes(newNodeId));

      for (const m of migrated) {
        assert.strictEqual(typeof m.key, 'string');
        assert.ok(nodesBefore.includes(m.from), `m.from ${m.from} must be a shard before add`);
        assert.strictEqual(m.to, newNodeId);
        const owner = nodeSelector.getOwnerForKey(m.key);
        assert.strictEqual(owner, newNodeId, `migrated key ${m.key} should own on new node`);
        const row = await shardRepository.get(newNodeId, m.key);
        assert.ok(row, `key ${m.key} missing on ${newNodeId}`);
        const oldRow = await shardRepository.get(m.from, m.key);
        assert.strictEqual(oldRow, null, `key ${m.key} should be gone from ${m.from}`);
      }

      const summary = {};
      for (const m of migrated) {
        summary[m.from] = (summary[m.from] || 0) + 1;
      }
      console.log(`[stress test 2] users=${nUsers} migrated=${migrated.length} fromShards=${JSON.stringify(summary)}`);

      await httpAgent
        .delete(`/api/nodes/${encodeURIComponent(newNodeId)}`)
        .timeout(superagentNodeOpTimeout())
        .expect(200);
      await deleteKeysWithPrefix(nodeSelector.listPhysicalNodes(), prefix);
    }
  );

  it(
    'test 3: pre-seed users, delete shard under HTTP load — remapped report + SHARD_BUSY',
    { timeout: pickTimeoutMs() },
    async function () {
      if (!(await dbAvailable())) return this.skip();

      const total = stressCount();
      const victim = 'node_2';
      const prefix = `su3-${Date.now()}-`;

      let nodes = [...nodeSelector.listPhysicalNodes()];
      if (!nodes.includes(victim)) {
        await httpAgent
          .post('/api/nodes')
          .timeout(superagentNodeOpTimeout())
          .send({ nodeId: victim })
          .expect(201);
        nodes = [...nodeSelector.listPhysicalNodes()];
      }
      for (const n of nodes) await shardRepository.ensureSchema(n);
      await deleteKeysWithPrefix(nodes, prefix);

      const t0 = Date.now();
      await runPool(total, stressConcurrency(), async (i) => {
        await kvService.put(`${prefix}${i}`, JSON.stringify({ i }));
      });
      console.log(`[stress test 3] pre-seeded ${total} keys in ${Date.now() - t0}ms`);

      const stats = { ok: 0, busy: 0, other: 0 };
      const failureSamples = [];
      let stop = false;

      async function storm() {
        let local = 0;
        while (!stop) {
          const key = `${prefix}http-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const res = await httpAgent.post('/api/kv').send({ key, value: '{}' });
          if (res.status === 201) stats.ok++;
          else if (res.status === 503 && res.body?.code === 'SHARD_BUSY') stats.busy++;
          else {
            stats.other++;
            if (failureSamples.length < 200) {
              failureSamples.push({ status: res.status, code: res.body?.code, body: res.body });
            }
          }
          local++;
          if (local > 50_000) break;
        }
      }

      const workers = httpWorkers();
      const storms = Array.from({ length: workers }, () => storm());

      const deletePromise = (async () => {
        await new Promise((r) => setTimeout(r, 120));
        return httpAgent
          .delete(`/api/nodes/${encodeURIComponent(victim)}`)
          .timeout(superagentNodeOpTimeout());
      })();

      const delRes = await deletePromise;
      assert.strictEqual(delRes.status, 200, delRes.text);
      const { remapped, removed } = delRes.body;
      assert.strictEqual(removed, victim);
      assert.ok(Array.isArray(remapped));

      for (const m of remapped) {
        assert.strictEqual(m.from, victim);
        assert.ok(m.to && m.to !== victim);
        assert.strictEqual(nodeSelector.getOwnerForKey(m.key), m.to);
      }

      stop = true;
      await Promise.all(storms);

      const fromShardCounts = {};
      for (const m of remapped) {
        fromShardCounts[m.to] = (fromShardCounts[m.to] || 0) + 1;
      }

      console.log(
        `[stress test 3] remapped=${remapped.length} targets=${JSON.stringify(fromShardCounts)} ` +
          `httpDuringDelete ok=${stats.ok} SHARD_BUSY=${stats.busy} other=${stats.other}`
      );
      if (failureSamples.length) {
        console.log('[stress test 3] non-201 samples (first 5):', failureSamples.slice(0, 5));
      }

      if (total >= 500 && remapped.length >= 50) {
        assert.ok(stats.busy > 0, 'expected some HTTP requests to receive 503 SHARD_BUSY while node was removed');
      } else {
        console.warn(
          '[stress test 3] Skipping strict SHARD_BUSY assert (use STRESS_USER_COUNT>=500 for overlap)'
        );
      }
      assert.ok(remapped.length > 0, 'expected non-empty remapped report when victim had data');

      await httpAgent
        .post('/api/nodes')
        .timeout(superagentNodeOpTimeout())
        .send({ nodeId: victim })
        .expect(201);
      await deleteKeysWithPrefix(nodeSelector.listPhysicalNodes(), prefix);

      const nodesAfter = nodeSelector.listPhysicalNodes();
      assert.ok(nodesAfter.includes(victim), `${victim} must be present after restore`);
    }
  );
});
