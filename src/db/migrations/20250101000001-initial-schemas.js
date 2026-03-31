/**
 * Sequelize migration: create initial node schemas and kv tables.
 */

module.exports = {
  async up(queryInterface) {
    const config = require('../../config');
    const nodes = config.initialNodes || ['node_0', 'node_1', 'node_2'];

    for (const schemaName of nodes) {
      const safe = schemaName.replace(/"/g, '""');
      await queryInterface.sequelize.query(`CREATE SCHEMA IF NOT EXISTS "${safe}"`);
      await queryInterface.sequelize.query(`
        CREATE TABLE IF NOT EXISTS "${safe}".kv (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          created_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
    }
  },

  async down(queryInterface) {
    const config = require('../../config');
    const nodes = config.initialNodes || ['node_0', 'node_1', 'node_2'];

    for (const schemaName of nodes) {
      const safe = schemaName.replace(/"/g, '""');
      await queryInterface.sequelize.query(`DROP SCHEMA IF EXISTS "${safe}" CASCADE`);
    }
  },
};
