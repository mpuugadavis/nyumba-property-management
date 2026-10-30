import './load-env.mjs';
process.env.NYUMBA_LOCAL_BUILT = 'true';
process.env.NODE_ENV = 'development';
const { startServer } = await import('../backend/server.mjs');
await startServer();
