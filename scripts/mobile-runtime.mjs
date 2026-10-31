import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
export function nativeFingerprint(root) {
  const hash = createHash('sha256');
  const contents = (filename) =>
    /\.(ttf|otf|png)$/i.test(filename)
      ? fs.readFileSync(filename)
      : fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json')));
  delete config.expo.version;
  delete config.expo.android.versionCode;
  hash.update(JSON.stringify(config));
  for (const file of ['package-lock.json', 'app.config.js', 'assets/icon.png'])
    hash.update(file).update(contents(path.join(root, file)));
  for (const dir of ['certs', 'assets/fonts']) {
    for (const file of fs.readdirSync(path.join(root, dir)).sort()) {
      const name = path.join(root, dir, file);
      if (fs.statSync(name).isFile()) hash.update(dir + '/' + file).update(contents(name));
    }
  }
  return hash.digest('hex');
}
