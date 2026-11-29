import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Copy is neutral Spanish ("tú"), never Rioplatense voseo. Only forms that are
// voseo in every context are listed: "subí" or "elegí" are also the preterite
// ("te elegí") and are reviewed by hand instead.
const VOSEO_FORMS = [
  'actualizá', 'agregá', 'amás', 'arrastrá', 'completá', 'completalo', 'compartís', 'contanos', 'creá',
  'eliminás', 'escaneá', 'hacé', 'ingresá', 'intentá', 'mirá', 'pagá', 'podés', 'preferís', 'presioná',
  'querés', 'renová', 'revisá', 'sos', 'tenés', 'tocá', 'usá', 'verificá', 'vos',
];
const VOSEO = new RegExp(`(?<!\\p{L})(${VOSEO_FORMS.join('|')})(?!\\p{L})`, 'iu');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) return sourceFiles(fullPath);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [fullPath] : [];
  });
}

describe('Spanish copy', () => {
  it('uses no voseo forms', () => {
    const root = path.resolve(__dirname);
    const offenders = sourceFiles(root).flatMap((file) =>
      readFileSync(file, 'utf8').split('\n').flatMap((line, index) => {
        const match = VOSEO.exec(line);
        return match ? [`${path.relative(root, file)}:${index + 1} "${match[1]}"`] : [];
      }),
    );

    expect(offenders).toEqual([]);
  });
});
