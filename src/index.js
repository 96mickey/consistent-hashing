/**
 * Application entry: Express server + static UI.
 * Shared wiring lives in appContext.js (import ring, services, etc. from there).
 */

const path = require('path');
const express = require('express');
const config = require('./config');
const { ring } = require('./appContext');
const apiRouter = require('./routes');

const app = express();
app.use(express.json());
app.use('/api', apiRouter);

const clientDist = path.join(__dirname, '..', 'client', 'dist');
const publicDir = path.join(__dirname, '..', 'public');
if (require('fs').existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.use(express.static(publicDir));
  app.get('/', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

/** Export for tests */
module.exports = { app, ring };

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`Server listening on http://localhost:${config.port}`);
    console.log('Nodes in ring:', ring.getNodes());
  });
}
