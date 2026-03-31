/**
 * Kv model factory — one Sequelize model per schema (node).
 * Same table structure in each schema: key (PK), value, created_at.
 */

const { DataTypes } = require('sequelize');

const modelCache = new Map();

/**
 * Returns a Sequelize model for the kv table in the given schema.
 * @param {import('sequelize').Sequelize} sequelize
 * @param {string} schemaName - e.g. 'node_0'
 * @returns {import('sequelize').ModelStatic<import('sequelize').Model>}
 */
function getKvModel(sequelize, schemaName) {
  const key = schemaName;
  if (modelCache.has(key)) return modelCache.get(key);

  const Kv = sequelize.define(
    `Kv_${schemaName.replace(/[^a-z0-9_]/gi, '_')}`,
    {
      key: {
        type: DataTypes.STRING,
        primaryKey: true,
      },
      value: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      created_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW,
        field: 'created_at',
      },
    },
    {
      schema: schemaName,
      tableName: 'kv',
      timestamps: false,
      createdAt: false,
      updatedAt: false,
    }
  );

  modelCache.set(key, Kv);
  return Kv;
}

/**
 * Clear cached model for a schema (e.g. after dropping that schema).
 */
function clearKvModelCache(schemaName) {
  if (schemaName) modelCache.delete(schemaName);
  else modelCache.clear();
}

module.exports = { getKvModel, clearKvModelCache };
