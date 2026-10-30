import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Use one explicit, ignored configuration file; inherited host secrets take priority.
const config = fileURLToPath(new URL('../.env.local', import.meta.url));
if (existsSync(config)) process.loadEnvFile(config);
