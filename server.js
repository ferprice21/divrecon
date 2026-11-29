'use strict';
// Starts DivRecon: opens data/divrecon.db (created on first run) and serves
// the API and browser pages on http://localhost:3000 (PORT overrides).
const { openDatabase, resolveDbFile } = require('./src/db');
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const db = openDatabase();
const server = createApp(db).listen(PORT, () => {
  console.log(`DivRecon running at http://localhost:${PORT}`);
  console.log(`Database file: ${resolveDbFile()}`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
