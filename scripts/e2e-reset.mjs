// Reset the isolated local D1 state used by e2e tests.
import { rmSync } from 'node:fs';
rmSync('.wrangler/e2e-state', { recursive: true, force: true });
