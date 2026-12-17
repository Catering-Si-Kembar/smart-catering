import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LOGO_FILENAME = 'logo-katering-si-kembar.png';

/**
 * Resolves the Catering Si Kembar PNG logo path if present on disk.
 * Returns null when running in environments where web public assets are absent.
 */
export function resolveBusinessLogoPath(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'apps/api/assets', LOGO_FILENAME),
    path.resolve(currentDir, '../../assets', LOGO_FILENAME),
    path.resolve(currentDir, '../../../assets', LOGO_FILENAME),
    path.resolve(process.cwd(), 'apps/web/public', LOGO_FILENAME),
    path.resolve(process.cwd(), '../web/public', LOGO_FILENAME),
    path.resolve(currentDir, '../../../../web/public', LOGO_FILENAME),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}
