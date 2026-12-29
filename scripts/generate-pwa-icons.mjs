/**
 * Kept for the old command. Every logo and icon, the installed-app icons included, now comes from one drawing:
 *   node scripts/generate-brand-assets.cjs
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./generate-brand-assets.cjs', import.meta.url));
process.exit(spawnSync(process.execPath, [script], { stdio: 'inherit' }).status ?? 1);
