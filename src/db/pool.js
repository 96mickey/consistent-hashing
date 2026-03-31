/**
 * PostgreSQL connection pools: one pool per node (schema) plus a raw pool for migrations.
 * Per prompt: "All PostgreSQL node connections must use a connection pool per node."
 * Each node gets its own Pool instance; we set search_path when acquiring a client.
 */

const { Pool } = require('pg');
const config = require('../config');

const poolDefaults = {
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
};

/** Raw pool for migrations and schema operations (no node/schema binding). */
let rawPool = null;

/** One pool per node (schema). Keys = nodeId. */
const nodePools = new Map();

function getRawPool() {
  if (!rawPool) {
    rawPool = new Pool({
      connectionString: config.databaseUrl,
      ...poolDefaults,
    });
    rawPool.on('error', (err) => console.error('Unexpected raw pool error', err));
  }
  return rawPool;
}

/**
 * Get or create a connection pool for the given node (schema).
 * Each node has its own pool so connections are isolated per node.
 */
function getPoolForNode(nodeId) {
  let pool = nodePools.get(nodeId);
  if (!pool) {
    pool = new Pool({
      connectionString: config.databaseUrl,
      ...poolDefaults,
    });
    pool.on('error', (err) => console.error(`Unexpected pool error for node ${nodeId}`, err));
    nodePools.set(nodeId, pool);
  }
  return pool;
}

/**
 * Execute a query in the context of a specific node (schema).
 * Uses that node's dedicated pool and sets search_path so table "kv" resolves to node_id.kv.
 */
async function query(nodeId, sql, params = []) {
  const pool = getPoolForNode(nodeId);
  const client = await pool.connect();
  const safeSchema = String(nodeId).replace(/"/g, '""');
  try {
    await client.query(`SET search_path TO "${safeSchema}"`);
    return await client.query(sql, params);
  } finally {
    client.release();
  }
}

/**
 * Run a query without binding to a node (migrations, schema create/drop).
 */
async function queryRaw(sql, params = []) {
  const client = await getRawPool().connect();
  try {
    return await client.query(sql, params);
  } finally {
    client.release();
  }
}

/**
 * Ensure a schema and kv table exist for the given node.
 */
async function ensureNodeSchema(nodeId) {
  const safeSchema = String(nodeId).replace(/"/g, '""');
  await queryRaw(`CREATE SCHEMA IF NOT EXISTS "${safeSchema}"`);
  await queryRaw(`
    CREATE TABLE IF NOT EXISTS "${safeSchema}".kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

/**
 * Drop a node's schema (after migrating keys away). Also closes that node's pool.
 */
async function dropNodeSchema(nodeId) {
  const safeSchema = String(nodeId).replace(/"/g, '""');
  await queryRaw(`DROP SCHEMA IF EXISTS "${safeSchema}" CASCADE`);
  closeNodePool(nodeId);
}

/**
 * Close and remove the pool for a node (e.g. after node removal).
 */
function closeNodePool(nodeId) {
  const pool = nodePools.get(nodeId);
  if (pool) {
    pool.end().catch((err) => console.error(`Error closing pool for ${nodeId}:`, err));
    nodePools.delete(nodeId);
  }
}

async function closePool() {
  const closePromises = [];
  for (const [nodeId, pool] of nodePools) {
    closePromises.push(pool.end().catch((e) => console.error(e)));
  }
  nodePools.clear();
  if (rawPool) {
    closePromises.push(rawPool.end());
    rawPool = null;
  }
  await Promise.all(closePromises);
}

/** For backwards compatibility and migrations that need a single pool reference. */
function getPool() {
  return getRawPool();
}

module.exports = {
  getPool,
  getPoolForNode,
  query,
  queryRaw,
  ensureNodeSchema,
  dropNodeSchema,
  closeNodePool,
  closePool,
};
