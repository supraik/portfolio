/** Alert pipeline — implemented in Phase 5. */
import type { AppConfig } from './config';
import type { IngestResult } from './ingest';

export async function afterIngest(_env: Env, _cfg: AppConfig, _result: IngestResult): Promise<void> {}
export async function sendDigest(_env: Env, _cfg: AppConfig, _now: Date): Promise<void> {}
