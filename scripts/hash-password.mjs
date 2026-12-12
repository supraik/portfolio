// Usage: node scripts/hash-password.mjs "<your dashboard password>"
// Prints the SHA-256 hex to store as the DASHBOARD_PASSWORD_HASH secret.
// Also prints fresh random values for the other secrets if you need them.
import { createHash, randomBytes } from 'node:crypto';

const pw = process.argv[2];
if (!pw || pw.length < 12) {
  console.error('Give a password of at least 12 characters:  node scripts/hash-password.mjs "<password>"');
  process.exit(1);
}
console.log(`DASHBOARD_PASSWORD_HASH=${createHash('sha256').update(pw).digest('hex')}`);
console.log(`SESSION_SIGNING_SECRET=${randomBytes(32).toString('hex')}`);
console.log(`IP_HASH_SALT=${randomBytes(16).toString('hex')}`);
console.log(`OWNER_OPTOUT_TOKEN=${randomBytes(18).toString('base64url')}`);
