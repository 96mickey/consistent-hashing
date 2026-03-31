/**
 * Schema lifecycle via Sequelize — create/drop schemas and kv table.
 * Used when adding a new node (ensure) or removing one (drop).
 */

const { sequelize } = require('./sequelize');
const { clearKvModelCache } = require('./models/Kv');

/**
 * Create schema and kv table if they do not exist.
 */
async function ensureNodeSchema(nodeId) {
  const safeSchema = String(nodeId).replace(/"/g, '""');

  await sequelize.query(`CREATE SCHEMA IF NOT EXISTS "${safeSchema}"`);
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS "${safeSchema}".kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

/**
 * Drop schema and its tables. Clears cached Kv model for this schema.
 */
async function dropNodeSchema(nodeId) {
  const qi = sequelize.getQueryInterface();
  const safeSchema = String(nodeId).replace(/"/g, '""');

  await qi.dropSchema(safeSchema, { cascade: true });
  clearKvModelCache(nodeId);
}

module.exports = { ensureNodeSchema, dropNodeSchema };
