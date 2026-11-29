// Puts the Lela icon into the generated Android project, replacing the default Capacitor icon.
//   node scripts/android-icons.mjs
// Run it after "npx cap add android" (the GitHub workflow does this for you), then "npx cap sync android".
// Needs no extra packages: the ready-made icons live in android-icons/res.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'android-icons', 'res');
const to = path.join(root, 'android', 'app', 'src', 'main', 'res');

if (!fs.existsSync(path.join(root, 'android'))) {
  console.error('There is no android folder yet. Run "npx cap add android" first, then run this again.');
  process.exit(2);
}

// Remove the default Capacitor icon files so nothing can override the Lela icon.
for (const rel of [
  'drawable/ic_launcher_background.xml',
  'drawable-v24/ic_launcher_foreground.xml',
  'values/ic_launcher_background.xml',
]) fs.rmSync(path.join(to, rel), { force: true });

let count = 0;
const copy = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const src = path.join(dir, entry.name);
    if (entry.isDirectory()) { copy(src); continue; }
    const dest = path.join(to, path.relative(from, src));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    count++;
  }
};
copy(from);

// Check the manifest really uses the launcher icon.
const manifest = fs.readFileSync(path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
if (!manifest.includes('@mipmap/ic_launcher')) console.warn('Warning: AndroidManifest.xml does not use @mipmap/ic_launcher.');
console.log(`Lela icon installed (${count} files copied to android/app/src/main/res).`);
