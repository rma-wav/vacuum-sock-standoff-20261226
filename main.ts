// The Sock Would Not Move — a wordless western standoff, drawn entirely
// from code. A round robot vacuum faces one upright, unimpressed sock
// across a living-room rug at high noon. No text, no assets, no fonts.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024, H = 1024, SS = 2; // supersample 2x, box-downsample
const SW = W * SS, SH = H * SS;
const buf = new Uint8ClampedArray(SW * SH * 4);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16),
];

function blend(x: number, y: number, c: RGB, a: number) {
  if (x < 0 || y < 0 || x >= SW || y >= SH || a <= 0) return;
  const i = (y * SW + x) * 4, ia = 1 - a;
  buf[i] = c[0] * a + buf[i] * ia;
  buf[i + 1] = c[1] * a + buf[i + 1] * ia;
  buf[i + 2] = c[2] * a + buf[i + 2] * ia;
  buf[i + 3] = 255;
}

// filled ellipse, optional vertical gradient cTop -> cBot
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, cBot?: RGB) {
  const x0 = Math.floor((cx - rx) * SS), x1 = Math.ceil((cx + rx) * SS);
  const y0 = Math.floor((cy - ry) * SS), y1 = Math.ceil((cy + ry) * SS);
  for (let y = y0; y <= y1; y++) {
    const dy = (y / SS - cy) / ry;
    if (dy < -1 || dy > 1) continue;
    const t = (dy + 1) / 2;
    const col: RGB = cBot
      ? [c[0] + (cBot[0] - c[0]) * t, c[1] + (cBot[1] - c[1]) * t, c[2] + (cBot[2] - c[2]) * t]
      : c;
    const span = rx * Math.sqrt(1 - dy * dy);
    const xa = Math.ceil((cx - span) * SS), xb = Math.floor((cx + span) * SS);
    for (let x = Math.max(xa, x0); x <= Math.min(xb, x1); x++) blend(x, y, col, a);
  }
}

// filled polygon (even-odd scanline), optional vertical gradient by bbox
function poly(pts: [number, number][], c: RGB, a = 1, cBot?: RGB) {
  let minY = 1e9, maxY = -1e9;
  for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
  const y0 = Math.max(0, Math.floor(minY * SS)), y1 = Math.min(SH - 1, Math.ceil(maxY * SS));
  for (let y = y0; y <= y1; y++) {
    const yy = y / SS, xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > yy) !== (yj > yy)) xs.push(xi + ((yy - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((p, q) => p - q);
    const t = maxY > minY ? (yy - minY) / (maxY - minY) : 0;
    const col: RGB = cBot
      ? [c[0] + (cBot[0] - c[0]) * t, c[1] + (cBot[1] - c[1]) * t, c[2] + (cBot[2] - c[2]) * t]
      : c;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.ceil(xs[k] * SS), xb = Math.floor(xs[k + 1] * SS);
      for (let x = Math.max(0, xa); x <= Math.min(SW - 1, xb); x++) blend(x, y, col, a);
    }
  }
}

// thick round-capped line
function capsule(x1: number, y1: number, x2: number, y2: number, r: number, c: RGB, a = 1) {
  const minx = Math.min(x1, x2) - r, maxx = Math.max(x1, x2) + r;
  const miny = Math.min(y1, y2) - r, maxy = Math.max(y1, y2) + r;
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  for (let y = Math.floor(miny * SS); y <= Math.ceil(maxy * SS); y++) {
    for (let x = Math.floor(minx * SS); x <= Math.ceil(maxx * SS); x++) {
      const px = x / SS, py = y / SS;
      let t = ((px - x1) * dx + (py - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ddx = px - (x1 + t * dx), ddy = py - (y1 + t * dy);
      if (ddx * ddx + ddy * ddy <= r * r) blend(x, y, c, a);
    }
  }
}

function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, r: number, c: RGB, a = 1) {
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * 40));
  let px = cx + rx * Math.cos(a0), py = cy + ry * Math.sin(a0);
  for (let i = 1; i <= steps; i++) {
    const t = a0 + ((a1 - a0) * i) / steps;
    const x = cx + rx * Math.cos(t), y = cy + ry * Math.sin(t);
    capsule(px, py, x, y, r, c, a);
    px = x; py = y;
  }
}

// smooth closed shape through control points (Catmull-Rom)
function blob(pts: [number, number][], c: RGB, a = 1, cBot?: RGB) {
  const out: [number, number][] = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let s = 0; s < 10; s++) {
      const t = s / 10, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  poly(out, c, a, cBot);
}

function rect(x: number, y: number, w: number, h: number, c: RGB, a = 1, cBot?: RGB) {
  poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c, a, cBot);
}

// soft shadow: stacked shrinking translucent ellipses
function softEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a: number) {
  for (let i = 5; i >= 1; i--) ellipse(cx, cy, rx * (0.55 + 0.11 * i), ry * (0.55 + 0.11 * i), c, a / 3.2);
}

// ---------- room: warm wall, skirting, floorboards ----------
rect(0, 0, W, 470, hex("#f3d9ae"), 1, hex("#e8bf8a"));           // sunlit wall
rect(0, 430, W, 44, hex("#d9a86f"));                              // skirting shadow band
rect(0, 430, W, 10, hex("#f7e7c8"));                              // skirting top edge
rect(0, 474, W, H - 474, hex("#b07a45"), 1, hex("#8a5a30"));      // floor
for (let i = 0; i < 7; i++) {                                     // plank seams, perspective
  const y = 500 + i * i * 11 + i * 34;
  capsule(-20, y, W + 20, y - 14, 2.2, hex("#7c4f28"), 0.55);
}
for (let i = 0; i < 9; i++) {                                     // plank joints
  const x = 60 + i * 118;
  capsule(x, 486, x - 90, H, 1.8, hex("#7c4f28"), 0.30);
}
// picture frame silhouette on wall, blank canvas (no marks inside)
rect(96, 84, 196, 150, hex("#8a5a30"));
rect(112, 100, 164, 118, hex("#f8ecd2"));
ellipse(194, 150, 52, 30, hex("#e9c98f"), 0.8);                   // vague sun blob
poly([[112, 218], [180, 158], [232, 196], [276, 168], [276, 218]], hex("#c99a5e"), 0.85);

// ---------- high-noon window light: blind stripes ----------
for (let i = 0; i < 6; i++) {
  const x = 330 + i * 128;
  poly([[x, 0], [x + 62, 0], [x - 190, 1024], [x - 252, 1024]], hex("#fff3d0"), 0.16);
}
ellipse(560, 210, 520, 300, hex("#ffe9b8"), 0.20);                // warm glow

// ---------- rug: western border, fringe ----------
poly([[118, 612], [906, 612], [986, 946], [38, 946]], hex("#a63d2a"), 1, hex("#8c2f20"));
poly([[150, 634], [874, 634], [940, 922], [84, 922]], hex("#e8d3a8"));
poly([[182, 654], [842, 654], [896, 900], [128, 900]], hex("#b8502f"), 1, hex("#9c3d24"));
poly([[214, 676], [810, 676], [852, 878], [172, 878]], hex("#eed9ae"), 1, hex("#e2c48d"));
// diamond pattern along inner field edges
for (let i = 0; i < 7; i++) {
  const x = 262 + i * 84;
  poly([[x, 700], [x + 20, 722], [x, 744], [x - 20, 722]], hex("#a63d2a"), 0.75);
  poly([[x - 14, 838], [x + 8, 862], [x - 14, 886], [x - 36, 862]], hex("#a63d2a"), 0.65);
}
// fringe at near edge
for (let i = 0; i < 46; i++) {
  const x = 52 + i * 20.4;
  capsule(x, 944, x - 4 + (i % 3) * 4, 978, 2.6, hex("#e8d3a8"), 0.95);
}
// fringe at far edge
for (let i = 0; i < 40; i++) {
  const x = 132 + i * 19.6;
  capsule(x, 614, x + 2, 592, 2.2, hex("#e8d3a8"), 0.8);
}

// ---------- long noon shadows (drawn before actors) ----------
poly([[300, 780], [660, 886], [684, 928], [280, 850]], hex("#6e3418"), 0.38); // vacuum shadow stretching right
softEllipse(330, 806, 250, 46, hex("#5e2c12"), 0.55);
poly([[742, 800], [446, 900], [428, 860], [700, 788]], hex("#6e3418"), 0.38); // sock shadow reaching toward vacuum
softEllipse(742, 806, 130, 30, hex("#5e2c12"), 0.55);
softEllipse(572, 788, 66, 16, hex("#5e2c12"), 0.5);               // tumbleweed shadow

// ---------- the robot vacuum (left), leaning into the duel ----------
// dust puffs kicked up at rear wheels
for (const [x, y, r] of [[92, 742, 34], [128, 712, 26], [76, 700, 20], [150, 752, 22], [104, 776, 26]] as const) {
  ellipse(x, y, r, r * 0.72, hex("#e6d3ae"), 0.75);
  ellipse(x - r * 0.25, y - r * 0.25, r * 0.55, r * 0.4, hex("#f4e6c4"), 0.8);
}
// side-brush bristles splayed like hovering gunslinger fingers (front-right)
for (let i = 0; i < 7; i++) {
  const ang = -0.25 + i * 0.24;
  const bx = 472, by = 756;
  capsule(bx, by, bx + Math.cos(ang) * (86 - Math.abs(i - 3) * 7), by + Math.sin(ang) * 52 + 26, 4.5, hex("#e8b23a"));
  ellipse(bx + Math.cos(ang) * (86 - Math.abs(i - 3) * 7), by + Math.sin(ang) * 52 + 26, 6, 6, hex("#f5c95c"));
}
ellipse(472, 756, 19, 12, hex("#c98f22"));                        // brush hub
// main disc body, three-quarter: dark skirt, pale lid, tilted toward sock
ellipse(298, 726, 212, 100, hex("#3c4148"), 1, hex("#23272d"));  // skirt / bumper band
ellipse(298, 700, 212, 100, hex("#596069"), 1, hex("#3c4148"));  // mid shell
ellipse(306, 668, 202, 94, hex("#e9e6df"), 1, hex("#c9c4b8"));    // top lid (shifted right = lean)
ellipse(306, 656, 174, 76, hex("#f6f3ec"), 1, hex("#ddd8cc"));    // lid highlight deck
arc(306, 668, 202, 94, Math.PI * 0.08, Math.PI * 0.92, 5, hex("#a9a294"), 0.8); // lid rim front
// front bumper arc facing the sock
arc(298, 712, 208, 96, -Math.PI * 0.38, Math.PI * 0.42, 13, hex("#2b2f36"));
arc(298, 712, 208, 96, -Math.PI * 0.30, Math.PI * 0.10, 5, hex("#6b7280"), 0.9);
arc(298, 712, 196, 88, Math.PI * 0.62, Math.PI * 1.08, 4, hex("#565d66"), 0.9); // dustbin seam
// lidar turret on top
ellipse(300, 574, 62, 26, hex("#c9c4b8"));
poly([[238, 574], [362, 574], [362, 540], [238, 540]], hex("#dcd7cb"), 1, hex("#b3aea0"));
ellipse(300, 540, 62, 26, hex("#f0ece2"), 1, hex("#d8d2c4"));
ellipse(300, 538, 30, 13, hex("#3c4148"));                        // lidar window
ellipse(312, 534, 9, 5, hex("#ffb02e"));                          // lidar glint
// control button + status ring on lid
ellipse(372, 622, 24, 14, hex("#c9c4b8"));
ellipse(372, 619, 15, 8, hex("#596069"));
// the squint: one narrowed amber eye-light under an angled brow line
capsule(446, 700, 506, 714, 7, hex("#111417"));                   // brow over eye, slanted toward sock
ellipse(476, 726, 34, 10, hex("#ffb02e"));                        // narrowed eye slit
ellipse(476, 726, 34, 10, hex("#ffcf6e"), 0.45);
ellipse(490, 726, 8, 6, hex("#7a4a08"));                         // pupil, locked on sock
capsule(440, 748, 510, 742, 5, hex("#565d66"));                   // lower lid line
// sweat drop of effort near turret
blob([[408, 548], [424, 578], [408, 592], [392, 578]], hex("#9fd4e8"), 0.95);
ellipse(402, 574, 5, 8, hex("#e3f4fb"), 0.9);
// wheels peeking under skirt
ellipse(210, 816, 34, 18, hex("#1d2025"));
ellipse(424, 812, 32, 17, hex("#1d2025"));

// ---------- tumbleweed of dust-bunny fluff, mid-duel ----------
for (const [x, y, r] of [[572, 726, 38], [546, 744, 28], [600, 742, 29], [572, 700, 26], [548, 714, 22], [598, 712, 22]] as const) {
  ellipse(x, y, r, r * 0.85, hex("#bfa67e"), 0.95);
}
for (let i = 0; i < 14; i++) {                                    // stray fluff strands
  const ang = i * 0.85, r0 = 30 + (i % 4) * 9;
  capsule(572 + Math.cos(ang) * r0 * 0.5, 728 + Math.sin(ang) * r0 * 0.42,
          572 + Math.cos(ang) * r0, 728 + Math.sin(ang) * r0 * 0.8, 3, hex("#a98f66"), 0.85);
}
arc(572, 728, 28, 22, Math.PI * 0.9, Math.PI * 2.1, 3, hex("#a98f66"), 0.75);
arc(572, 728, 16, 12, Math.PI * 1.6, Math.PI * 3.0, 2.6, hex("#a98f66"), 0.75);
ellipse(572, 716, 6, 4, hex("#e8dcc0"));                          // lint glint
// rolling dust puff trailing the tumbleweed
ellipse(636, 776, 30, 17, hex("#e6d3ae"), 0.7);
ellipse(668, 788, 20, 12, hex("#e6d3ae"), 0.55);

// ---------- the sock (right), standing its ground ----------
// arms akimbo first (behind body): elbows out, hands on hips
capsule(726, 560, 664, 622, 13, hex("#0f6f6a"));                  // left upper arm
capsule(664, 622, 722, 664, 12, hex("#0f6f6a"));                  // left forearm to hip
ellipse(724, 666, 15, 13, hex("#12837c"));                        // hand on hip
capsule(852, 560, 916, 618, 13, hex("#0f6f6a"));                  // right upper arm
capsule(916, 618, 856, 662, 12, hex("#0f6f6a"));                  // right forearm
ellipse(854, 664, 15, 13, hex("#12837c"));
// sock silhouette: open cuff, leg, heel bulge (right), foot toe pointing
// left at the vacuum. Classic sock read, upright and unbothered.
blob([
  [716, 356], [788, 342], [856, 356],        // cuff top edge
  [862, 470], [858, 600],                     // right side of leg
  [884, 676], [876, 748],                     // heel bulge
  [830, 792], [726, 800],                     // sole
  [652, 792], [622, 756], [640, 716],         // toe, pointing at vacuum
  [706, 692], [714, 600], [712, 470],         // instep up the left side
], hex("#17a398"), 1, hex("#0d7a72"));
// side shading + belly highlight
blob([[812, 380], [856, 400], [854, 620], [876, 720], [838, 786], [806, 700], [800, 520]], hex("#0b6b64"), 0.55);
blob([[726, 420], [762, 408], [766, 640], [736, 690], [718, 560]], hex("#3ec2b4"), 0.65);
// cuff: ribbed band with cream + rust stripes, dark opening on top
blob([[716, 356], [788, 342], [856, 356], [858, 438], [714, 438]], hex("#0f857c"), 1, hex("#0b6b64"));
ellipse(786, 352, 70, 17, hex("#084f4a"));                        // open cuff mouth
ellipse(786, 350, 54, 11, hex("#063b37"));
capsule(716, 392, 858, 392, 9, hex("#f2e3c8"));                   // cream stripe
capsule(715, 416, 859, 416, 7, hex("#d96c33"));                   // rust stripe
for (let i = 0; i < 9; i++) {                                     // cuff ribs
  const x = 732 + i * 14;
  capsule(x, 362, x, 434, 2.6, hex("#084f4a"), 0.45);
}
// heel patch + toe cap in cream
blob([[864, 700], [884, 718], [874, 760], [852, 784], [852, 740]], hex("#f2e3c8"), 0.95);
blob([[652, 792], [622, 756], [638, 720], [668, 712], [676, 760], [670, 796]], hex("#f2e3c8"), 0.95);
arc(672, 752, 13, 40, Math.PI * 0.5, Math.PI * 1.5, 3.5, hex("#c9a86a"), 0.8);
// face: half-lidded, unimpressed, eyes cut left toward the vacuum
ellipse(752, 512, 21, 15, hex("#ffffff"));
ellipse(818, 512, 21, 15, hex("#ffffff"));
ellipse(742, 516, 9, 10, hex("#17323a"));                         // pupils slid left
ellipse(808, 516, 9, 10, hex("#17323a"));
blob([[728, 498], [776, 494], [778, 512], [730, 514]], hex("#0f857c"));   // heavy lids
blob([[794, 494], [842, 498], [840, 514], [792, 512]], hex("#0f857c"));
capsule(728, 512, 778, 510, 4.5, hex("#084f4a"));                 // lid lines
capsule(792, 510, 842, 512, 4.5, hex("#084f4a"));
capsule(726, 478, 776, 486, 7, hex("#084f4a"));                   // flat unimpressed brows
capsule(794, 486, 844, 478, 7, hex("#084f4a"));
capsule(762, 586, 812, 586, 6, hex("#084f4a"));                   // flat mouth
capsule(806, 586, 818, 578, 5, hex("#084f4a"));                   // tiny smirk tick
ellipse(716, 556, 16, 10, hex("#e88f6a"), 0.55);                  // cheek warmth
ellipse(856, 556, 16, 10, hex("#e88f6a"), 0.55);
// toe tapping: motion arcs at the toe tip
arc(632, 740, 24, 22, Math.PI * 0.70, Math.PI * 1.30, 4.5, hex("#7a4a22"), 0.85);
arc(632, 740, 40, 36, Math.PI * 0.78, Math.PI * 1.22, 4.5, hex("#7a4a22"), 0.55);


// vignette warmth at corners
for (let i = 0; i < 4; i++) {
  ellipse(0, 0, 340 - i * 60, 300 - i * 50, hex("#7a3c14"), 0.05);
  ellipse(W, 0, 340 - i * 60, 300 - i * 50, hex("#7a3c14"), 0.05);
  ellipse(0, H, 380 - i * 60, 260 - i * 40, hex("#5e2c12"), 0.06);
  ellipse(W, H, 380 - i * 60, 260 - i * 40, hex("#5e2c12"), 0.06);
}

// ---------- downsample + PNG encode (node:zlib only) ----------
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 4);
  raw[row] = 0;
  for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
      const i = ((y * SS + dy) * SW + x * SS + dx) * 4;
      r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
    }
    const o = row + 1 + x * 4, n = SS * SS;
    raw[o] = r / n; raw[o + 1] = g / n; raw[o + 2] = b / n; raw[o + 3] = 255;
  }
}
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Buffer): number {
  let c = -1;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`wrote ${join(outDir, "entry.png")} ${W}x${H} ${png.length} bytes`);
