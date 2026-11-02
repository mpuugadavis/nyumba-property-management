import { readFileSync } from 'node:fs';
import { hostedChecks } from './hosted-checks.mjs';
const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const result = await hostedChecks(config.vars.PUBLIC_ORIGIN);
console.log(JSON.stringify(result, null, 2));
if (!result.ready) process.exitCode = 1;
