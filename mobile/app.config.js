const base = require('./app.json').expo;
module.exports = { ...base, plugins: ['expo-secure-store', ['expo-build-properties', { android: { usesCleartextTraffic: process.env.NYUMBA_TEST_BUILD === '1' } }]] };
