// Generates the installed-app icons for Gokez Hub from the canonical artwork
// mart-hub/public/hub_app_icon_new.png. This artwork is used for the PWA /
// home-screen icons and the native Android launcher; the separate hub logo
// family (nav, header, favicon) is generated from gokez_hub_logo_removebg.png
// via gen-brand-assets.mjs.
//
// Requires ImageMagick (`magick`) on PATH. Re-run whenever hub_app_icon_new.png
// changes. The build stamps a fresh query string onto the PWA icon URLs in
// dist/manifest.json (see write-version.mjs), so installed PWAs pick up the new
// artwork on the next deploy without a reinstall.

import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');

const SOURCE = join(PUBLIC, 'hub_app_icon_new.png');

const ICON_SIZES = [96, 180, 192, 512];
const MASKABLE_SIZES = [192, 512];
const DENSITIES = [
  ['mdpi', 48, 108],
  ['hdpi', 72, 162],
  ['xhdpi', 96, 216],
  ['xxhdpi', 144, 324],
  ['xxxhdpi', 192, 432],
];

const logo = join(tmpdir(), 'gokez-hub-app-logo.png');

function magick(args) {
  return execFileSync('magick', args, { stdio: ['ignore', 'pipe', 'pipe'] });
}

function sourceBackground() {
  const pixel = magick([SOURCE, '-format', '%[pixel:p{5,5}]', 'info:']).toString().trim();
  const rgb = pixel.match(/(\d+),\s*(\d+),\s*(\d+)/);
  if (!rgb) throw new Error(`could not read background colour from ${SOURCE}`);
  return `#${rgb.slice(1).map(value => Number(value).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

const BACKGROUND = sourceBackground();

writeFileSync(
  join(RES, 'values', 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BACKGROUND}</color>\n</resources>\n`,
);

try {
  // Strip the source canvas once for the adaptive foreground. The mark stays
  // transparent so Android can place it inside the circular safe zone.
  magick([SOURCE, '-fuzz', '3%', '-transparent', BACKGROUND, '-trim', '+repage', `PNG32:${logo}`]);

  for (const size of ICON_SIZES) {
    magick([SOURCE, '-resize', `${size}x${size}`, '-strip', join(PUBLIC, 'icons', `icon-${size}.png`)]);
  }

  for (const size of MASKABLE_SIZES) {
    magick([SOURCE, '-resize', `${size}x${size}`, '-strip', join(PUBLIC, 'icons', `icon-maskable-${size}.png`)]);
  }

  for (const [density, launcherSize, adaptiveSize] of DENSITIES) {
    const mipmap = join(RES, `mipmap-${density}`);

    magick([SOURCE, '-resize', `${launcherSize}x${launcherSize}`, '-strip', join(mipmap, 'ic_launcher.png')]);

    const c = launcherSize / 2;
    magick([
      '(', SOURCE, '-resize', `${launcherSize}x${launcherSize}`, ')',
      '(', '-size', `${launcherSize}x${launcherSize}`, 'xc:none', '-fill', 'white',
      '-draw', `circle ${c},${c} ${c},0`, ')',
      '-compose', 'CopyOpacity', '-composite', '-strip',
      join(mipmap, 'ic_launcher_round.png'),
    ]);

    const mark = Math.round(adaptiveSize * 0.5);
    magick([
      '-size', `${adaptiveSize}x${adaptiveSize}`, 'xc:none',
      '(', logo, '-resize', `${mark}x${mark}`, ')',
      '-gravity', 'center', '-composite', '-strip',
      join(mipmap, 'ic_launcher_foreground.png'),
    ]);
  }

  console.log('[app-icons] generated PWA and Android launcher icons from hub_app_icon_new.png');
} finally {
  rmSync(logo, { force: true });
}
