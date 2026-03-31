/**
 * Application configuration.
 * Loads from environment; defaults for local development.
 */
const path = require('path');
// Load .env from project root so tests / tooling work even when process.cwd() is not the repo root.
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const DEFAULT_NODES = ['node_0', 'node_1', 'node_2'];

const DEFAULT_DB_HOST = 'localhost';
const DEFAULT_DB_PORT = '5432';
const DEFAULT_DB_NAME = 'consistent_hashing';
const DEFAULT_DB_USER = 'postgres';
const DEFAULT_DB_PASSWORD = 'postgres';

/**
 * Build a PostgreSQL connection URL from discrete env vars.
 * Uses DB_* first, then falls back to standard PG* names (libpq-style).
 * Empty DB_PASSWORD / PGPASSWORD → omit password segment (typical for peer/trust auth).
 */
function resolvePasswordForParts(user) {
  if (process.env.DB_PASSWORD !== undefined) return String(process.env.DB_PASSWORD);
  if (process.env.PGPASSWORD !== undefined) return String(process.env.PGPASSWORD);
  // Legacy default URL used postgres:postgres; keep that only for default user.
  if (user === DEFAULT_DB_USER) return DEFAULT_DB_PASSWORD;
  return '';
}

function buildDatabaseUrlFromParts() {
  const host = process.env.DB_HOST || process.env.PGHOST || DEFAULT_DB_HOST;
  const port = process.env.DB_PORT || process.env.PGPORT || DEFAULT_DB_PORT;
  const database = process.env.DB_NAME || process.env.PGDATABASE || DEFAULT_DB_NAME;
  const user = process.env.DB_USER || process.env.PGUSER || DEFAULT_DB_USER;
  const password = resolvePasswordForParts(user);

  const userEnc = encodeURIComponent(user);
  const auth =
    password !== '' ? `${userEnc}:${encodeURIComponent(password)}` : userEnc;
  const dbEnc = encodeURIComponent(database);

  return `postgresql://${auth}@${host}:${port}/${dbEnc}`;
}

/**
 * If DATABASE_URL is set (non-empty), use it; otherwise compose from DB_* / PG* parts.
 */
function resolveDatabaseUrl() {
  const direct = process.env.DATABASE_URL?.trim();
  if (direct) return direct;
  return buildDatabaseUrlFromParts();
}

const databaseUrl = resolveDatabaseUrl();

function partsFromDatabaseUrl(urlString) {
  try {
    const u = new URL(urlString);
    if (!/^postgres(ql)?:$/i.test(u.protocol)) return null;
    const pathDb = (u.pathname || '').replace(/^\//, '').split('?')[0];
    const database = pathDb ? decodeURIComponent(pathDb) : DEFAULT_DB_NAME;
    return {
      host: u.hostname || DEFAULT_DB_HOST,
      port: parseInt(u.port || DEFAULT_DB_PORT, 10),
      database,
      user: u.username ? decodeURIComponent(u.username) : DEFAULT_DB_USER,
      hasPassword: u.password !== '' && u.password != null,
    };
  } catch {
    return null;
  }
}

const userForDbExport = process.env.DB_USER || process.env.PGUSER || DEFAULT_DB_USER;
const passwordForDbExport = resolvePasswordForParts(userForDbExport);

const dbFromUrl = partsFromDatabaseUrl(databaseUrl);
const db = dbFromUrl || {
  host: process.env.DB_HOST || process.env.PGHOST || DEFAULT_DB_HOST,
  port: parseInt(process.env.DB_PORT || process.env.PGPORT || DEFAULT_DB_PORT, 10),
  database: process.env.DB_NAME || process.env.PGDATABASE || DEFAULT_DB_NAME,
  user: userForDbExport,
  hasPassword: passwordForDbExport !== '',
};

module.exports = {
  port: parseInt(process.env.PORT || '3000', 10),
  databaseUrl,
  /** Resolved connection parts (password never included). */
  db,
  /** Virtual nodes per physical node. Higher = smoother distribution. */
  vnodesPerNode: parseInt(process.env.VNODES_PER_NODE || '150', 10),
  /** Initial set of node IDs (schema names in PostgreSQL). */
  initialNodes: process.env.INITIAL_NODES ? process.env.INITIAL_NODES.split(',') : DEFAULT_NODES,
  /** Optional Redis URL for cache, pub/sub, redistribution status. If unset, Redis is disabled. */
  redisUrl: process.env.REDIS_URL || '',
  /** Set to true to log Sequelize SQL. */
  sequelizeLogging: process.env.SEQUELIZE_LOGGING === 'true',
};
