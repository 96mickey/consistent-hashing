/**
 * Optional Redis: cache (GET by key), pub/sub (ring state, redistribution status).
 * If REDIS_URL is not set, all functions are no-ops. Redis is supplementary only;
 * PostgreSQL remains the primary data store.
 */

const config = require('./config');

const CACHE_PREFIX = 'ch:kv:';
const RING_CHANNEL = 'consistent-hashing:ring';
const REDIST_CHANNEL = 'consistent-hashing:redistribution';
const CACHE_TTL_SEC = 60;

let client = null;
let subscriber = null;

async function getClient() {
  if (!config.redisUrl) return null;
  if (client) return client;
  try {
    const Redis = require('ioredis');
    client = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
    client.on('error', (err) => console.error('Redis client error', err.message));
    return client;
  } catch (e) {
    if (e.code !== 'MODULE_NOT_FOUND') console.error('Redis init error', e.message);
    return null;
  }
}

/**
 * Get cached value for a key. Returns null if cache miss or Redis disabled.
 */
async function getCached(key) {
  const c = await getClient();
  if (!c) return null;
  try {
    const raw = await c.get(CACHE_PREFIX + key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/**
 * Set cache for a key (e.g. after GET /kv/:key).
 */
async function setCached(key, value) {
  const c = await getClient();
  if (!c) return;
  try {
    await c.setex(CACHE_PREFIX + key, CACHE_TTL_SEC, JSON.stringify(value));
  } catch (e) {
    // ignore
  }
}

/**
 * Invalidate cache for one key (e.g. after POST /kv for that key) or all (on node add/remove).
 */
async function invalidateCache(key) {
  const c = await getClient();
  if (!c) return;
  try {
    if (key != null) await c.del(CACHE_PREFIX + key);
    else {
      let cursor = '0';
      do {
        const [next, keys] = await c.scan(cursor, 'MATCH', `${CACHE_PREFIX}*`, 'COUNT', 256);
        cursor = next;
        if (keys.length) await c.del(...keys);
      } while (cursor !== '0');
    }
  } catch (e) {
    // ignore
  }
}

/**
 * Publish current ring state so other instances can stay in sync.
 */
async function publishRingState(state) {
  const c = await getClient();
  if (!c) return;
  try {
    await c.publish(RING_CHANNEL, JSON.stringify(state));
  } catch (e) {
    // ignore
  }
}

/**
 * Publish redistribution start/end and payload (e.g. migrated keys).
 */
async function publishRedistribution(phase, payload) {
  const c = await getClient();
  if (!c) return;
  try {
    await c.publish(REDIST_CHANNEL, JSON.stringify({ phase, ...payload }));
  } catch (e) {
    // ignore
  }
}

/**
 * Subscribe to ring state changes (for multi-instance setups). Optional.
 */
async function subscribeToRing(cb) {
  if (!config.redisUrl) return;
  try {
    const Redis = require('ioredis');
    subscriber = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
    await subscriber.subscribe(RING_CHANNEL);
    subscriber.on('message', (ch, msg) => {
      if (ch === RING_CHANNEL) try { cb(JSON.parse(msg)); } catch (e) {}
    });
  } catch (e) {
    // ignore
  }
}

async function quit() {
  if (client) {
    await client.quit().catch(() => {});
    client = null;
  }
  if (subscriber) {
    await subscriber.quit().catch(() => {});
    subscriber = null;
  }
}

module.exports = {
  getCached,
  setCached,
  invalidateCache,
  publishRingState,
  publishRedistribution,
  subscribeToRing,
  quit,
};
