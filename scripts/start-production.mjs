import './load-env.mjs';
process.env.NODE_ENV = 'production';
const { startServer } = await import('../backend/server.mjs');
await startServer();
