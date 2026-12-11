import { createWriteStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { ZipFile } from 'yazl';

/**
 * Writes a plugin fixture as a zip without shelling out to the `zip` binary, so the suite runs
 * wherever Node runs. Entry names use forward slashes and file modes are carried over the way
 * `zip -r` carries them.
 */
export async function writePluginZip(sourceRoot: string, zipPath: string): Promise<void> {
  const zip = new ZipFile();
  const output = createWriteStream(zipPath);
  const done = new Promise<void>((resolve, reject) => {
    output.on('close', resolve);
    output.on('error', reject);
    zip.outputStream.on('error', reject);
  });
  zip.outputStream.pipe(output);

  for (const file of await collect(sourceRoot)) {
    const info = await stat(path.join(sourceRoot, file));
    zip.addFile(path.join(sourceRoot, file), file, { mode: 0o100000 | (info.mode & 0o777) });
  }
  zip.end();

  await done;
}

async function collect(root: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (relativeDir: string): Promise<void> => {
    const dir = path.join(root, relativeDir);
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const relative = relativeDir === '' ? entry.name : path.join(relativeDir, entry.name);
      if (entry.isDirectory()) {
        await walk(relative);
      } else if (entry.isFile()) {
        files.push(relative.split(path.sep).join('/'));
      }
    }
  };
  await walk('');
  return files.toSorted((a, b) => a.localeCompare(b));
}
