/**
 * Sequelize instance — single connection pool for the app.
 * Schemas (node_0, node_1, …) are set per-model via getKvModel(sequelize, schemaName).
 */

const { Sequelize } = require('sequelize');
const config = require('../config');

const sequelize = new Sequelize(config.databaseUrl, {
  dialect: 'postgres',
  logging: config.sequelizeLogging === true ? console.log : false,
  pool: {
    max: 10,
    min: 0,
    acquire: 5000,
    idle: 30000,
  },
  define: {
    underscored: true,
    timestamps: false,
  },
});

module.exports = { sequelize };
