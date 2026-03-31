# Consistent Hashing Ring

A full-stack implementation of **consistent hashing** with a visual UI. Keys are hashed onto a ring and stored in the correct PostgreSQL "node" (schema). The UI shows the ring, key assignments, and supports adding/removing nodes with key remapping.

## Features

- **Consistent hashing ring** implemented from scratch in Node.js (no black-box CH libraries)
- **Virtual nodes (vnodes)** per physical node for even distribution
- **PostgreSQL** as primary store with multiple schemas as simulated nodes (`node_0`, `node_1`, `node_2`)
- **Sequelize** — all DB access via Sequelize (Kv model per schema, migrations, schema create/drop)
- **Data redistribution** — on add node, keys that now hash to the new node are migrated; on remove, keys are remapped to remaining nodes (transactional put-then-delete)
- **Cluster operation lock** — while a node is being added or removed (redistribution in progress), KV, ring, and node-list API calls return **503** with `code: "SHARD_BUSY"` so clients don’t read/write against a moving ring. Second concurrent add/remove also gets **503**. In-process only; use a distributed lock if you run multiple API processes.
- **Optional Redis** — cache for GET by key, pub/sub for ring state and redistribution status (supplementary only)
- **REST API** to add/get keys, list keys with assignments, add/remove nodes (with redistribution)
- **React UI** (optional): list/create/edit/delete users; each user is stored on the hash ring (key = `user:...`, value = JSON); delete nodes to see users reshuffle across remaining nodes
- **Visual UI** (vanilla): ring diagram, add key-value form, assignment feedback, keys table, node management, and **redistribution feedback** (migrated/remapped keys when nodes change)
- **Migrations** to create all node schemas and tables
- **Tests**: unit tests (ring, vnodes, edge cases), integration tests (correct schema, redistribution, API)

## Project structure (modular / MCP-style)

```
consistent/
├── package.json
├── README.md
├── .env.example
├── src/
│   ├── appContext.js      # Wired ring + nodeSelector + services (import from here app-wide)
│   ├── index.js           # Express entry: mounts api router + static
│   ├── config.js          # Port, DB URL, vnodes, initial nodes, optional REDIS_URL
│   ├── hashRing.js        # Consistent hashing algorithm only (no HTTP/DB)
│   ├── redis.js           # Optional: cache, publish ring state & redistribution
│   ├── errors/
│   │   ├── AppError.js
│   │   └── errorHandler.js   # Central Express error middleware
│   ├── validation/
│   │   ├── validate.js       # validateBody / validateParams middleware
│   │   └── schemas/          # Joi schemas (kv, nodes)
│   ├── infra/
│   │   └── shardOperationLock.js  # Exclusive lock during add/remove node + redistribution
│   ├── middleware/
│   │   ├── requireShardIdle.js    # 503 when lock held (KV, ring, GET nodes)
│   │   └── beginShardExclusive.js # Acquire lock for POST/DELETE nodes until response ends
│   ├── utils/
│   │   └── asyncHandler.js   # async route wrapper → next(err)
│   ├── models/
│   │   ├── index.js
│   │   └── shard.repository.js   # Per-node CRUD (data access only)
│   ├── sharding/
│   │   └── nodeSelector.js      # Ring-only: which node owns a key
│   ├── services/
│   │   ├── index.js       # Factory exports (wiring happens in appContext.js)
│   │   ├── kvService.js
│   │   └── nodeManagement.service.js
│   ├── controllers/
│   │   ├── kv.controller.js    # require('../appContext')
│   │   ├── nodes.controller.js
│   │   └── ring.controller.js
│   ├── routes/
│   │   ├── index.js       # Express router; mounts kv/nodes/ring sub-routers
│   │   ├── kv.routes.js   # require('../controllers/kv.controller')
│   │   ├── nodes.routes.js
│   │   └── ring.routes.js
│   ├── db/
│   │   ├── sequelize.js        # Sequelize instance (single pool)
│   │   ├── schemaManager.js    # ensureNodeSchema / dropNodeSchema via Sequelize
│   │   ├── models/
│   │   │   └── Kv.js           # getKvModel(sequelize, schemaName) — Kv table per schema
│   │   ├── shardRepository.js  # Re-exports models (backward compat)
│   │   ├── kvStore.js
│   │   ├── migrate.js          # Sequelize migration runner (JS migrations)
│   │   └── migrations/          # *.js migrations (up/down with queryInterface)
├── client/                 # React app (Vite): users CRUD + node management
│   ├── src/
│   │   ├── App.jsx        # User list, create/edit modal, node add/remove, redistribution banners
│   │   └── api.js         # /api/kv, /api/nodes
│   └── dist/              # Production build (served by Express when present)
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js             # Ring, form, keys table, node pills, redistribution feedback
└── tests/
    ├── hashRing.test.js        # Unit: hashing, vnodes, add/remove, empty/single node
    ├── shardOperationLock.test.js
    ├── integration.test.js     # DB assignment, duplicate key, redistribution API
    └── stress-sharding.test.js # Opt-in: bulk sharding, add-node report, delete under load (RUN_STRESS=1)
```

## Architecture (separation of concerns)

- **`hashRing.js`** — Pure consistent hashing (vnodes, add/remove logical nodes).
- **`sharding/nodeSelector.js`** — Only answers “which physical node owns this key?” and exposes ring topology. No SQL.
- **Models** (`models/shard.repository.js`) — Data access only: per-node put/get/del/list/ensureSchema. No key routing.
- **Services** — `kvService` (CRUD), `nodeManagement.service` (add/remove node + redistribution). Use nodeSelector + models.
- **Controllers** — Parse req, call service, send res. Optional Redis pub/sub in nodes controller.
- **Routes** — Path → controller only; `asyncHandler` maps service `err.code` to HTTP status.

**Flow: Route → (validation) → Controller → Service → Model.** **`appContext.js`** wires `ring` → `nodeSelector` → `kvService` / `nodeManagementService` once; controllers and routes import from `appContext` (no constructor injection).

The model layer uses **Sequelize**: `models/shard.repository.js` calls `db/models/Kv.js` (one Kv model per schema) and `db/schemaManager.js` for schema lifecycle.

### Validation & errors

- **Joi** — Schemas in `src/validation/schemas/`; middleware in `src/validation/validate.js` (`validateBody`, `validateParams`).
- **Central error handler** — `src/errors/errorHandler.js` (mounted on the API router after routes): Joi → 400 + `details`, `AppError` → `statusCode`, service `err.code` → mapped status, else 500.
- **AppError** — `src/errors/AppError.js` for explicit HTTP errors from any layer.
- **asyncHandler** — `src/utils/asyncHandler.js` forwards rejected promises to `next(err)` only (no inline status mapping in controllers).

## Prerequisites

- **Node.js** 18+
- **PostgreSQL** 14+ (local or Docker)

## Setup

### 1. Clone and install

```bash
cd consistent
npm install
```

### 2. Create the database

Using `psql` or any PostgreSQL client:

```sql
CREATE DATABASE consistent_hashing;
```

Or with Docker:

```bash
docker run -d --name pg-consistent -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=consistent_hashing -p 5432:5432 postgres:16-alpine
```

### 3. Environment

Copy the example env and set your DB URL if needed:

```bash
cp .env.example .env
```

Edit `.env`:

- **Database** — either `DATABASE_URL` (full connection string), **or** discrete `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (used when `DATABASE_URL` is unset). Standard `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` are also supported as fallbacks. Defaults match `postgresql://postgres:postgres@localhost:5432/consistent_hashing` when using the default `postgres` user; set `DB_PASSWORD=` empty for peer/trust auth (common on macOS with your OS username).
- `VNODES_PER_NODE` — default `150`
- `PORT` — default `3000`
- `REDIS_URL` — optional; if set, enables cache (GET by key) and pub/sub (ring state, redistribution). Omit to disable Redis.

### 4. Run migrations (Sequelize)

```bash
npm run migrate
```

Runs JS migrations in `src/db/migrations/` (e.g. `20250101000001-initial-schemas.js`), creating schemas `node_0`, `node_1`, `node_2` and a `kv` table in each. Rollback with `npm run migrate:down`.

### 5. Start the server

```bash
npm start
```

Open **http://localhost:3000** in your browser.

### 6. (Optional) React UI — users and hash ring in production

- **Development**: run the API and React dev server side by side:
  - Terminal 1: `npm start` (API on :3000)
  - Terminal 2: `npm run start:client` (Vite dev server, proxies `/api` to :3000)
  - Open the URL Vite prints (e.g. http://localhost:5173).
- **Production**: build the React app and serve it from Express:
  - `npm run build:client` then `npm start`. Open http://localhost:3000 for the React app (user list, create/edit/delete users, add/remove nodes, redistribution feedback).

## Usage

1. **Add a key-value pair** — Enter key and value, click "Store". The UI shows the hash and the node the key was assigned to; the ring and table update.
2. **View the ring** — The diagram shows node positions (by first vnode hash) and key positions. The table lists all keys with hash and node.
3. **Add a node** — Enter e.g. `node_3`, click "Add node". The ring gains the new node; keys that now hash to it are **migrated** from other nodes. The UI shows how many keys were migrated and from/to which nodes.
4. **Remove a node** — Click × on a node pill. Keys on that node are **remapped** to the remaining nodes; the UI shows which keys moved where, then the schema is dropped.

## API

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/kv` | Body: `{ "key", "value" }`. Stores in the node for that key; returns `{ key, value, hash, nodeId }`. |
| `GET`  | `/api/kv` | List all keys with `key`, `value`, `hash`, `nodeId`. |
| `GET`  | `/api/kv/:key` | Get one key: value, hash, nodeId. |
| `GET`  | `/api/ring` | Ring state: `ring` (array of `{ hash, nodeId }`), `nodes`, `ringSize`. |
| `GET`  | `/api/nodes` | Current node list. |
| `POST` | `/api/nodes` | Body: `{ "nodeId" }`. Add node (creates schema + table), run redistribution, return `migrated: [{ key, from, to }]`. |
| `DELETE` | `/api/nodes/:nodeId` | Remove node; remap keys to others, drop schema; return `remapped: [{ key, from, to }]`. |

## Tests

```bash
# Unit tests (no DB)
npm run test:unit

# Integration tests (require PostgreSQL and migrations)
npm run test:integration

# All tests (stress suite is skipped unless RUN_STRESS=1)
npm test

# Stress / load scenarios (PostgreSQL required): bulk users, migration report, node delete + SHARD_BUSY
npm run test:stress

# Same with ~1M users (very long; tune STRESS_CONCURRENCY)
npm run test:stress:1m
```

Integration tests skip if the database is unavailable.

**Stress tests** (`tests/stress-sharding.test.js`) run only when `RUN_STRESS=1` (see `npm run test:stress`). They use `kvService` for fast bulk inserts, one **`http.createServer(app).listen(0)`** plus **`request.agent(server)`** (avoids per-call servers / `ETIMEDOUT`, and avoids Supertest auto-`close()` on the first finished request / `ECONNRESET` under concurrency), and log migration summaries. Environment variables: `STRESS_USER_COUNT` (default `10000`), `STRESS_CONCURRENCY`, `STRESS_TEST2_USERS`, `STRESS_HTTP_WORKERS`.

## Hashing details

- **Ring size**: 32-bit space `0 .. 2^32 - 1`.
- **Key hash**: SHA-256 of the key string, first 4 bytes read as big-endian uint32.
- **Vnode position**: Hash of `"nodeId#vnodeIndex"` (e.g. `node_0#0`, `node_0#1`, …).
- **Lookup**: Key hashes to `h`; we binary-search the sorted ring for the first vnode with `hash >= h` (wrap to 0 if none). That vnode’s `nodeId` is the owner.

Vnodes spread each physical node over the ring so key distribution stays even when nodes are added or removed.

## Data redistribution

- **On add node**: After adding the node to the ring and creating its schema, the backend scans all keys on other nodes. Any key that now hashes to the new node is moved: `put` to the new node then `delete` from the old (put-then-delete to avoid data loss). The response includes `migrated: [{ key, from, to }]`.
- **On remove node**: All keys on the removed node are read; the node is removed from the ring; each key is written to its new owner (by current ring). If any remap fails, successful writes are rolled back on the target shards, the removed node is re-added to the ring, and the API returns **500** with `code: REMAP_PARTIAL_FAILURE`. On full success the old schema is dropped. The response includes `remapped: [{ key, from, to }]`.

## Running the new additions (on top of existing project)

1. Install new dependency: `npm install` (adds `ioredis`, `supertest` in dev).
2. Ensure PostgreSQL is running and migrations are applied: `npm run migrate`.
3. (Optional) Set `REDIS_URL` in `.env` for cache and pub/sub; leave unset to run without Redis.
4. Start the server: `npm start`. Open http://localhost:3000.
5. Add/remove nodes and add keys; the UI shows redistribution feedback (migrated/remapped keys).
6. Run tests: `npm run test:unit` and `npm run test:integration` (integration requires DB).

## Rollback migrations

To drop node schemas and the migrations table:

```bash
npm run migrate:down
```

This is destructive; only use in development.
