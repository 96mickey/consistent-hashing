/**
 * Sequelize migration runner — runs JS migrations in order.
 * Usage: node src/db/migrate.js [up|down]
 */

const path = require('path');
const fs = require('fs');
const { sequelize } = require('./sequelize');
const config = require('../config');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const MIGRATION_TABLE = '_migrations';

async function ensureMigrationsTable(queryInterface) {
  await queryInterface.sequelize.query(`
    CREATE TABLE IF NOT EXISTS public."${MIGRATION_TABLE}" (
      name VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

async function getApplied(queryInterface) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT name FROM public."${MIGRATION_TABLE}" ORDER BY name`
  );
  return new Set(rows.map((r) => r.name));
}

async function recordMigration(queryInterface, name) {
  await queryInterface.sequelize.query(
    `INSERT INTO public."${MIGRATION_TABLE}" (name) VALUES ($1)`,
    { bind: [name] }
  );
}

async function removeMigration(queryInterface, name) {
  await queryInterface.sequelize.query(
    `DELETE FROM public."${MIGRATION_TABLE}" WHERE name = $1`,
    { bind: [name] }
  );
}

async function up() {
  const queryInterface = sequelize.getQueryInterface();
  await ensureMigrationsTable(queryInterface);
  const applied = await getApplied(queryInterface);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.js') && f.match(/^\d{14}-.+/))
    .sort();

  for (const file of files) {
    const name = path.basename(file, '.js');
    if (applied.has(name)) continue;

    const migration = require(path.join(MIGRATIONS_DIR, file));
    if (typeof migration.up !== 'function') continue;

    console.log('Running migration:', name);
    await migration.up(queryInterface, sequelize.Sequelize);
    await recordMigration(queryInterface, name);
  }
  console.log('Migrations complete.');
}

async function down() {
  const queryInterface = sequelize.getQueryInterface();
  const applied = await getApplied(queryInterface);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.js') && f.match(/^\d{14}-.+/))
    .sort()
    .reverse();

  for (const file of files) {
    const name = path.basename(file, '.js');
    if (!applied.has(name)) continue;

    const migration = require(path.join(MIGRATIONS_DIR, file));
    if (typeof migration.down !== 'function') continue;

    console.log('Rolling back migration:', name);
    await migration.down(queryInterface, sequelize.Sequelize);
    await removeMigration(queryInterface, name);
  }

  console.log('Migrations rolled back.');
}

async function main() {
  const direction = process.argv[2] === 'down' ? 'down' : 'up';
  try {
    if (direction === 'up') await up();
    else await down();
  } catch (err) {
    console.error(err);
    process.exit(1);
  } finally {
    await sequelize.close();
  }
}

main();
