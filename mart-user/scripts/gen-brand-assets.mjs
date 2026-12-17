import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const ICONS = join(PUBLIC, 'icons');
const SOURCE = join(PUBLIC, 'gokez_mart_logo_new.webp');
const LOGO = join(PUBLIC, 'gokez_mart_logo.webp');
const WORDMARK = join(PUBLIC, 'gokez_mart_brand_name.webp');
function magick(args) {
  return execFileSync('magick', args, { stdio: ['ignore', 'pipe', 'pipe'] });
}

function fit(w, h) {
  return [
    SOURCE,
    '-resize',
    `${w}x${h}`,
    '-background',
    'none',
    '-gravity',
    'center',
    '-extent',
    `${w}x${h}`,
    '-strip',
  ];
}

function webp(w, h, name) {
  magick([...fit(w, h), '-quality', '82', `WEBP:${name}`]);
}

webp(400, 400, LOGO);

function combinedBrand(name) {
  magick([
    '-size', '722x272', 'xc:none',
    '(', LOGO, '-trim', '+repage', '-resize', '204x236', ')',
    '-gravity', 'west', '-geometry', '+8+0', '-composite',
    '(', WORDMARK, '-trim', '+repage', '-resize', '480x210', ')',
    '-gravity', 'east', '-geometry', '+10+0', '-composite',
    '-strip', '-quality', '92', `WEBP:${name}`,
  ]);
}

combinedBrand(join(PUBLIC, 'logo_and_brand_no_slogan.webp'));

const ICON_BG = '#FDC503';
function fitOnBg(w, h, bg = ICON_BG, scale = 0.78) {
  const mark = Math.round(Math.min(w, h) * scale);
  return [
    '-size', `${w}x${h}`, `xc:${bg}`,
    '(', SOURCE, '-resize', `${mark}x${mark}`, ')',
    '-gravity', 'center', '-composite', '-strip',
  ];
}
function pngBg(w, h, name, scale = 0.78) {
  magick([...fitOnBg(w, h, ICON_BG, scale), '-define', 'png:compression-level=9', `PNG32:${name}`]);
}
pngBg(16, 16, join(PUBLIC, 'favicon-16.png'), 0.82);
pngBg(32, 32, join(PUBLIC, 'favicon-32.png'), 0.82);
pngBg(96, 96, join(ICONS, 'mart-logo-96.png'), 0.76);
pngBg(192, 192, join(ICONS, 'mart-logo-192.png'), 0.76);
pngBg(512, 512, join(ICONS, 'mart-logo-512.png'), 0.76);

magick([
  '(', ...fitOnBg(16, 16, ICON_BG, 0.82), ')',
  '(', ...fitOnBg(32, 32, ICON_BG, 0.82), ')',
  '(', ...fitOnBg(48, 48, ICON_BG, 0.82), ')',
  '-strip',
  join(PUBLIC, 'favicon.ico'),
]);

magick([
  '-size', '1000x1000', `xc:${ICON_BG}`,
  '(', SOURCE, '-resize', '520x520', ')',
  '-gravity', 'center', '-composite', '-strip', '-quality', '86',
  'JPEG:' + join(PUBLIC, 'gokez_mart_og.jpg'),
]);

console.log('[brand-assets] generated non-app logos from gokez_mart_logo_new.webp and combined brand art from gokez_mart_logo.webp + gokez_mart_brand_name.webp');
