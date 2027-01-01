/**
 * Generates Finora launcher icon / adaptive icon / favicon / splash assets from the
 * provided logo mark. Source mark lives outside the repo, so the generated PNGs are
 * the committed artifacts; re-run only when the mark changes.
 *   node scripts/build-brand-assets.js /tmp/finora_logo_mark.png
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const SRC = process.argv[2] || '/tmp/finora_logo_mark.png';
const OUT = path.join(__dirname, '..', 'assets');
const WORK = fs.mkdtempSync('/tmp/finora-assets-');

// Cream background sampled from the logo PNG corners (248,248,246).
const CREAM = '(248, 248, 246)';
const FOREST = '(20, 56, 44)';

if (!fs.existsSync(SRC)) {
  console.error(`Logo mark not found: ${SRC}`);
  process.exit(1);
}

// 1. Trim the mark out of its cream canvas -> transparent RGBA PNG.
const trimmed = path.join(WORK, 'mark.png');
execFileSync('python3', ['-c', `
from PIL import Image
bg = (248, 248, 246)
im = Image.open(${JSON.stringify(SRC)}).convert('RGBA')
w, h = im.size
# Flatten cream to transparent, keep anti-aliased edges as partial alpha.
out = Image.new('RGBA', (w, h))
src = im.load()
dst = out.load()
for y in range(h):
    for x in range(w):
        r, g, b, a = src[x, y]
        d = abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2])
        alpha = 0 if d < 24 else (255 if d > 96 else int((d - 24) * 255 / 72))
        dst[x, y] = (r, g, b, alpha)
out = out.crop(out.getbbox())
out.save(${JSON.stringify(trimmed)})
print('trimmed', out.size)
`], { stdio: 'inherit' });

function render(name, size, padRatio, transparent, fill, extra) {
  const target = path.join(OUT, name);
  execFileSync('python3', ['-c', `
from PIL import Image
mark = Image.open(${JSON.stringify(trimmed)})
W, H = mark.size
size = ${size}
pad = int(size * ${padRatio})
box = size - 2 * pad
scale = min(box / W, box / H)
nw, nh = max(1, round(W * scale)), max(1, round(H * scale))
m = mark.resize((nw, nh), Image.LANCZOS)
canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0) if ${transparent ? 'True' : 'False'} else ${CREAM} + (255,))
if ${fill ? 'True' : 'False'}:
    solid = Image.new('RGBA', m.size, ${FOREST} + (255,))
    solid.putalpha(m.getchannel('A'))
    m = solid
canvas.alpha_composite(m, ((size - nw) // 2, (size - nh) // 2))
canvas.save(${JSON.stringify(target)})
`], { stdio: 'inherit' });
  console.log(name, size);
}

// Launcher icon: mark centered on cream, 12% breathing room.
render('icon.png', 1024, 0.12, false, false);
// Android adaptive foreground: mark scaled into the 66% safe zone, transparent.
render('android-icon-foreground.png', 1024, 0.17, true, false);
// Monochrome (themed icons): single-colour silhouette.
render('android-icon-monochrome.png', 1024, 0.17, true, true);
// Web favicon.
render('favicon.png', 48, 0.06, false, false);
// Splash logo (contain, so keep generous padding).
render('splash-icon.png', 512, 0.16, true, false);

// Adaptive background: flat cream.
const bgTarget = path.join(OUT, 'android-icon-background.png');
execFileSync('python3', ['-c', `
from PIL import Image
Image.new('RGB', (1024, 1024), (248, 248, 246)).save(${JSON.stringify(bgTarget)})
`], { stdio: 'inherit' });
console.log('android-icon-background.png 1024 (flat cream)');

fs.rmSync(WORK, { recursive: true, force: true });
