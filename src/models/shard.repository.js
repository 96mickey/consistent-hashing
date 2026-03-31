/**
 * Shard repository (model layer) — per-node CRUD via Sequelize.
 * Callers pass nodeId (schema name); no key-routing logic here.
 */

const { sequelize } = require('../db/sequelize');
const { getKvModel } = require('../db/models/Kv');
const { ensureNodeSchema } = require('../db/schemaManager');

async function put(nodeId, key, value) {
  const Kv = getKvModel(sequelize, nodeId);
  await Kv.upsert({ key, value });
}

async function get(nodeId, key) {
  const Kv = getKvModel(sequelize, nodeId);
  const row = await Kv.findOne({ where: { key } });
  return row ? row.toJSON() : null;
}

async function getAllFromNode(nodeId) {
  const Kv = getKvModel(sequelize, nodeId);
  const rows = await Kv.findAll({ order: [['key', 'ASC']] });
  return rows.map((r) => r.toJSON());
}

async function ensureSchema(nodeId) {
  await ensureNodeSchema(nodeId);
}

async function del(nodeId, key) {
  const Kv = getKvModel(sequelize, nodeId);
  await Kv.destroy({ where: { key } });
}

module.exports = {
  put,
  get,
  getAllFromNode,
  ensureSchema,
  ensureNode: ensureSchema,
  del,
};
