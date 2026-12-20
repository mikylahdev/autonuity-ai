/**
 * AUTONUITY Academy certificates: one layout, drawn two ways.
 *   toPDF()  a print-ready PDF (US Letter, landscape), tagged for assistive technology: download, print and email.
 *   toSVG()  the same certificate as SVG, for the preview on screen.
 *
 * The design is the founder-approved landscape design (the V6 Full Build brief, page 7): white, navy and gold; the crest
 * with the official North Star logo (embedded unaltered, never recoloured); laurels; the learner's name in script; the
 * seal; the programme banner; the founder line; a working QR code; the slogan, "Understand. Question. Use
 * thoughtfully." (from the certificate's tagline; the founder chose it on Dec 12, 2026)
 * The founder's signature is drawn only from an approved signature file. Until one exists, the line stays blank.
 * Every value printed comes from an issued credential record: nothing is a sample.
 *
 * Used in the browser (academy-learn.js, academy-portal.js) and on the server (worker/academy/delivery.js).
 * Standard web APIs only: no dependencies and no network requests.
 */

export const PAGE = { width: 792, height: 612 }; // US Letter, landscape, in points
const W = PAGE.width;
const H = PAGE.height;
const CX = W / 2;

export const COLORS = {
  navy: "#091E30", // Midnight Navy, the brand's own
  fold: "#030D18",
  ink: "#0B2038",
  gold: "#B08A3C",
  goldLight: "#D4B465",
  goldDark: "#86662A",
  cream: "#F7F1DE",
  white: "#FFFFFF",
  line: "#B4C0D3",
};
const C = COLORS;

// ------------------------------------------------------------------------------------------------ type metrics
// Advance widths (1/1000 em) of the PDF standard Times fonts for Windows-1252 (WinAnsiEncoding), characters 32 to 126.
const ASCII = {
  TR: [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500,
    500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722,
    722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333,
    500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541],
  TB: [250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500,
    500, 500, 500, 333, 333, 570, 570, 570, 500, 930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667, 944, 722,
    778, 611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333, 278, 333, 581, 500, 333, 500, 556, 444, 556, 444, 333,
    500, 556, 278, 333, 556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520],
  TI: [250, 333, 420, 500, 500, 833, 778, 214, 333, 333, 500, 675, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500,
    500, 500, 500, 333, 333, 675, 675, 675, 500, 920, 611, 611, 667, 722, 611, 611, 722, 722, 333, 444, 667, 556, 833, 667,
    722, 611, 722, 611, 500, 556, 722, 611, 833, 611, 556, 556, 389, 278, 389, 422, 500, 333, 500, 500, 444, 500, 444, 278,
    500, 500, 278, 278, 444, 278, 722, 500, 500, 500, 500, 389, 389, 278, 500, 444, 667, 444, 444, 389, 400, 275, 400, 541],
  TBI: [250, 389, 555, 500, 500, 833, 778, 278, 333, 333, 500, 570, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500,
    500, 500, 500, 333, 333, 570, 570, 570, 500, 832, 667, 667, 667, 722, 667, 667, 722, 778, 389, 500, 667, 611, 889, 722,
    722, 611, 722, 667, 556, 611, 722, 667, 889, 667, 611, 611, 333, 278, 333, 570, 500, 333, 500, 500, 444, 500, 444, 333,
    500, 556, 278, 278, 500, 278, 778, 556, 500, 500, 500, 389, 389, 278, 556, 444, 667, 500, 444, 389, 348, 220, 348, 570],
};
const FONT_ORDER = ["TR", "TB", "TI", "TBI"];
export const FONTS = { TR: "Times-Roman", TB: "Times-Bold", TI: "Times-Italic", TBI: "Times-BoldItalic" };
// Characters 128 to 255: [Roman, Bold, Italic, Bold Italic], or a letter whose width they share.
const UPPER = {
  0x80: [500, 500, 500, 500], 0x82: [333, 333, 333, 333], 0x83: [500, 500, 500, 500], 0x84: [444, 500, 556, 500],
  0x85: [1000, 1000, 889, 1000], 0x86: [500, 500, 500, 500], 0x87: [500, 500, 500, 500], 0x88: [333, 333, 333, 333],
  0x89: [1000, 1000, 1000, 1000], 0x8A: "S", 0x8B: [333, 333, 333, 333], 0x8C: [889, 1000, 944, 944], 0x8E: "Z",
  0x91: [333, 333, 333, 333], 0x92: [333, 333, 333, 333], 0x93: [444, 500, 556, 500], 0x94: [444, 500, 556, 500],
  0x95: [350, 350, 350, 350], 0x96: [500, 500, 500, 500], 0x97: [1000, 1000, 889, 1000], 0x98: [333, 333, 333, 333],
  0x99: [980, 1000, 980, 1000], 0x9A: "s", 0x9B: [333, 333, 333, 333], 0x9C: [722, 722, 667, 722], 0x9E: "z", 0x9F: "Y",
  0xA0: " ", 0xA1: [333, 333, 389, 389], 0xA2: [500, 500, 500, 500], 0xA3: [500, 500, 500, 500], 0xA4: [500, 500, 500, 500],
  0xA5: [500, 500, 500, 500], 0xA6: [200, 220, 275, 220], 0xA7: [500, 500, 500, 500], 0xA8: [333, 333, 333, 333],
  0xA9: [760, 747, 760, 747], 0xAA: [276, 300, 276, 266], 0xAB: [500, 500, 500, 500], 0xAC: [564, 570, 675, 606], 0xAD: "-",
  0xAE: [760, 747, 760, 747], 0xAF: [333, 333, 333, 333], 0xB0: [400, 400, 400, 400], 0xB1: [564, 570, 675, 570],
  0xB2: [300, 300, 300, 300], 0xB3: [300, 300, 300, 300], 0xB4: [333, 333, 333, 333], 0xB5: [500, 556, 500, 576],
  0xB6: [453, 540, 523, 500], 0xB7: [250, 250, 250, 250], 0xB8: [333, 333, 333, 333], 0xB9: [300, 300, 300, 300],
  0xBA: [310, 330, 310, 300], 0xBB: [500, 500, 500, 500], 0xBC: [750, 750, 750, 750], 0xBD: [750, 750, 750, 750],
  0xBE: [750, 750, 750, 750], 0xBF: [444, 500, 500, 500], 0xC6: [889, 1000, 889, 944], 0xD0: [722, 722, 722, 722],
  0xD7: [564, 570, 675, 570], 0xDE: [556, 611, 611, 611], 0xDF: [500, 556, 500, 500], 0xE6: [667, 722, 667, 722],
  0xF0: [500, 500, 500, 500], 0xF7: [564, 570, 675, 570], 0xFE: [500, 556, 500, 500],
};
// 0xC0 to 0xFF: accented letters take their base letter's width ("_": listed in UPPER).
const BASE = "AAAAAA_CEEEEIIII_NOOOOO_OUUUUY__aaaaaa_ceeeeiiii_nooooo_ouuuuy_y";
const CP1252 = new Map([[0x20AC, 0x80], [0x201A, 0x82], [0x0192, 0x83], [0x201E, 0x84], [0x2026, 0x85], [0x2020, 0x86],
  [0x2021, 0x87], [0x02C6, 0x88], [0x2030, 0x89], [0x0160, 0x8A], [0x2039, 0x8B], [0x0152, 0x8C], [0x017D, 0x8E],
  [0x2018, 0x91], [0x2019, 0x92], [0x201C, 0x93], [0x201D, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02DC, 0x98], [0x2122, 0x99], [0x0161, 0x9A], [0x203A, 0x9B], [0x0153, 0x9C], [0x017E, 0x9E], [0x0178, 0x9F]]);

export function charWidth(font, code) {
  if (code >= 32 && code <= 126) return ASCII[font][code - 32];
  let u = UPPER[code];
  if (u === undefined && code >= 0xC0 && BASE[code - 0xC0] !== "_") u = BASE[code - 0xC0];
  if (typeof u === "string") return ASCII[font][u.charCodeAt(0) - 32];
  return u ? u[FONT_ORDER.indexOf(font)] : 0;
}

/** Text as Windows-1252 codes, or null if a character has none (then the text needs another way to be drawn). */
export function winAnsi(text) {
  const out = [];
  for (const ch of String(text).normalize("NFC")) {
    const u = ch.codePointAt(0);
    if ((u >= 0x20 && u <= 0x7E) || (u >= 0xA0 && u <= 0xFF)) out.push(u);
    else if (CP1252.has(u)) out.push(CP1252.get(u));
    else return null;
  }
  return out;
}

/** The width of a line of text in points: glyph advances plus the character spacing between glyphs. */
export function measure(font, size, text, cs = 0) {
  const codes = winAnsi(text);
  if (!codes) throw new Error("This text has characters outside Windows-1252.");
  let w = 0;
  for (const c of codes) w += charWidth(font, c);
  return (w / 1000) * size + cs * Math.max(0, codes.length - 1);
}

function wrap(font, size, text, maxWidth, cs = 0) {
  const lines = [];
  let line = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(font, size, next, cs) > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// ------------------------------------------------------------------------------------------------ QR code
// Byte mode, error correction level M (15% recovery), versions 1 to 40, the mask with the lowest penalty.
// Follows ISO/IEC 18004; the tables and steps are those of Project Nayuki's reference implementation (MIT).
const ECC_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28,
  28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28,
  29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

function rawModules(ver) {
  let n = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const align = Math.floor(ver / 7) + 2;
    n -= (25 * align - 10) * align - 55;
    if (ver >= 7) n -= 36;
  }
  return n;
}
const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_M[ver] * BLOCKS_M[ver];

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11D);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xFF;
}

function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const result = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor); });
  }
  return result;
}

/** A QR code for `text`: a square array of rows, true for a dark module. */
export function qrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text)));
  let ver = 1;
  for (; ver <= 40; ver += 1) {
    const bits = 4 + (ver <= 9 ? 8 : 16) + bytes.length * 8;
    if (bits <= dataCodewords(ver) * 8) break;
  }
  if (ver > 40) throw new Error("Too much text for a QR code.");
  const bb = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i -= 1) bb.push((val >>> i) & 1); };
  put(4, 4);
  put(bytes.length, ver <= 9 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(ver) * 8;
  put(0, Math.min(4, capacity - bb.length));
  put(0, (8 - (bb.length % 8)) % 8);
  for (let pad = 0xEC; bb.length < capacity; pad ^= 0xEC ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bb.length; i += 8) data.push(bb.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

  // Error correction, then interleave the blocks.
  const numBlocks = BLOCKS_M[ver];
  const eccLen = ECC_M[ver];
  const raw = Math.floor(rawModules(ver) / 8);
  const numShort = numBlocks - (raw % numBlocks);
  const shortLen = Math.floor(raw / numBlocks);
  const div = rsDivisor(eccLen);
  const blocks = [];
  for (let i = 0, k = 0; i < numBlocks; i += 1) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const codewords = [];
  for (let i = 0; i < blocks[0].length; i += 1) {
    blocks.forEach((block, j) => { if (i !== shortLen - eccLen || j >= numShort) codewords.push(block[i]); });
  }

  const size = ver * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const setFn = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < size; i += 1) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
  const finder = (x, y) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && xx < size && yy >= 0 && yy < size) setFn(xx, yy, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  const align = [];
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2;
    const step = Math.floor((ver * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    for (let pos = size - 7; align.length < n - 1; pos -= step) align.unshift(pos);
    align.unshift(6);
  }
  align.forEach((ax, i) => align.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) setFn(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }));
  const formatBits = (mask) => {
    const d = (0 << 3) | mask; // level M is 00
    let rem = d;
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((d << 10) | rem) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i += 1) setFn(8, i, bit(i));
    setFn(8, 7, bit(6));
    setFn(8, 8, bit(7));
    setFn(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) setFn(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) setFn(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) setFn(8, size - 15 + i, bit(i));
    setFn(8, size - 8, true);
  };
  formatBits(0);
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }
  // The data, in the zigzag order.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!fn[y][x] && i < codewords.length * 8) {
          mod[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0;
          i += 1;
        }
      }
    }
  }
  const masks = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const applyMask = (m) => {
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fn[y][x] && masks[m](x, y)) mod[y][x] = !mod[y][x];
  };
  const penalty = () => {
    let result = 0;
    const addHistory = (run, history) => {
      if (history[0] === 0) run += size;
      history.pop();
      history.unshift(run);
    };
    const countPatterns = (h) => {
      const n = h[1];
      const core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
      return (core && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (core && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
    };
    const terminate = (color, run, history) => {
      if (color) { addHistory(run, history); run = 0; }
      run += size;
      addHistory(run, history);
      return countPatterns(history);
    };
    for (const horizontal of [true, false]) {
      for (let a = 0; a < size; a += 1) {
        let runColor = false;
        let run = 0;
        const history = [0, 0, 0, 0, 0, 0, 0];
        for (let b = 0; b < size; b += 1) {
          const dark = horizontal ? mod[a][b] : mod[b][a];
          if (dark === runColor) {
            run += 1;
            if (run === 5) result += 3;
            else if (run > 5) result += 1;
          } else {
            addHistory(run, history);
            if (!runColor) result += countPatterns(history) * 40;
            runColor = dark;
            run = 1;
          }
        }
        result += terminate(runColor, run, history) * 40;
      }
    }
    for (let y = 0; y < size - 1; y += 1) {
      for (let x = 0; x < size - 1; x += 1) {
        const c = mod[y][x];
        if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) result += 3;
      }
    }
    const dark = mod.reduce((s, row) => s + row.filter(Boolean).length, 0);
    const total = size * size;
    result += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return result;
  };
  let best = 0;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m += 1) {
    applyMask(m);
    formatBits(m);
    const score = penalty();
    if (score < bestScore) { best = m; bestScore = score; }
    applyMask(m);
  }
  applyMask(best);
  formatBits(best);
  return mod;
}

// ------------------------------------------------------------------------------------------------ shapes
const r3 = (n) => Math.round(n * 1000) / 1000;

function arcSegs(cx, cy, r, a1, a2) {
  const out = [];
  const n = Math.max(1, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 2) - 1e-9));
  const d = (a2 - a1) / n;
  const k = (4 / 3) * Math.tan(d / 4);
  for (let i = 0; i < n; i += 1) {
    const t1 = a1 + i * d;
    const t2 = t1 + d;
    const x1 = cx + r * Math.cos(t1);
    const y1 = cy + r * Math.sin(t1);
    const x2 = cx + r * Math.cos(t2);
    const y2 = cy + r * Math.sin(t2);
    out.push(["C", x1 - k * r * Math.sin(t1), y1 + k * r * Math.cos(t1), x2 + k * r * Math.sin(t2), y2 - k * r * Math.cos(t2), x2, y2]);
  }
  return out;
}

function circle(cx, cy, r) {
  return [["M", cx + r, cy], ...arcSegs(cx, cy, r, 0, 2 * Math.PI), ["Z"]];
}

/** The frame's outline at inset d: straight edges with concave corners centred on points inset c, radius R. */
function framePath(d, R, c = 16) {
  const e = d - c;
  const s = Math.sqrt(R * R - e * e);
  const b = Math.atan2(e, s);
  const L = c;
  const T = c;
  const Rr = W - c;
  const B = H - c;
  return [
    ["M", L + s, d], ["L", Rr - s, d], ...arcSegs(Rr, T, R, Math.PI - b, Math.PI / 2 + b),
    ["L", W - d, B - s], ...arcSegs(Rr, B, R, (3 * Math.PI) / 2 - b, Math.PI + b),
    ["L", L + s, H - d], ...arcSegs(L, B, R, 2 * Math.PI - b, (3 * Math.PI) / 2 + b),
    ["L", d, T + s], ...arcSegs(L, T, R, Math.PI / 2 - b, b), ["Z"],
  ];
}

function shieldPath(cx, y0, w, h) {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  return [
    ["M", x0, y0 + 0.1 * h],
    ["C", x0 + 0.25 * w, y0 + 0.1 * h, cx - 0.14 * w, y0 + 0.05 * h, cx, y0],
    ["C", cx + 0.14 * w, y0 + 0.05 * h, x1 - 0.25 * w, y0 + 0.1 * h, x1, y0 + 0.1 * h],
    ["L", x1, y0 + 0.52 * h],
    ["C", x1, y0 + 0.78 * h, cx + 0.22 * w, y0 + 0.9 * h, cx, y0 + h],
    ["C", cx - 0.22 * w, y0 + 0.9 * h, x0, y0 + 0.78 * h, x0, y0 + 0.52 * h],
    ["Z"],
  ];
}

function leaf(bx, by, ux, uy, len, wid) {
  const nx = -uy;
  const ny = ux;
  const tx = bx + ux * len;
  const ty = by + uy * len;
  const p = (a, b) => [bx + ux * len * a + nx * wid * b, by + uy * len * a + ny * wid * b];
  return [["M", bx, by], ["C", ...p(0.22, 0.62), ...p(0.66, 0.58), tx, ty], ["C", ...p(0.66, -0.58), ...p(0.22, -0.62), bx, by], ["Z"]];
}

/** A laurel branch from base to tip, bulging outward; `mirror` is the x it is reflected about (null: as drawn). */
function laurel(ops, base, tip, bulge, pairs, leafLen, mirror = null, stem = 1.1) {
  const mx = (p) => (mirror === null ? p : [2 * mirror - p[0], p[1]]);
  const midx = (base[0] + tip[0]) / 2;
  const midy = (base[1] + tip[1]) / 2;
  let dx = tip[0] - base[0];
  let dy = tip[1] - base[1];
  const len = Math.hypot(dx, dy);
  dx /= len;
  dy /= len;
  const ctrl = [midx + dy * bulge, midy - dx * bulge];
  const at = (t) => [
    (1 - t) ** 2 * base[0] + 2 * (1 - t) * t * ctrl[0] + t * t * tip[0],
    (1 - t) ** 2 * base[1] + 2 * (1 - t) * t * ctrl[1] + t * t * tip[1],
  ];
  const tangent = (t) => {
    const x = 2 * (1 - t) * (ctrl[0] - base[0]) + 2 * t * (tip[0] - ctrl[0]);
    const y = 2 * (1 - t) * (ctrl[1] - base[1]) + 2 * t * (tip[1] - ctrl[1]);
    const l = Math.hypot(x, y);
    return [x / l, y / l];
  };
  const stemPath = [["M", ...mx(base)]];
  for (let i = 1; i <= 12; i += 1) stemPath.push(["L", ...mx(at(i / 12))]);
  const leaves = [];
  for (let i = 0; i < pairs; i += 1) {
    for (const side of [1, -1]) {
      const t = 0.06 + (0.86 * i) / pairs + (side > 0 ? 0 : 0.035);
      const [px, py] = at(t);
      const [ux, uy] = tangent(t);
      const nx = uy * side * (bulge > 0 ? -1 : 1);
      const ny = -ux * side * (bulge > 0 ? -1 : 1);
      const ang = 0.72;
      let lx = ux * Math.cos(ang) + nx * Math.sin(ang);
      let ly = uy * Math.cos(ang) + ny * Math.sin(ang);
      const ll = Math.hypot(lx, ly);
      lx /= ll;
      ly /= ll;
      const L = leafLen * (1 - 0.42 * t);
      leaves.push({ d: leaf(px, py, lx, ly, L, L * 0.36), outer: side > 0 });
    }
  }
  const [tx, ty] = tangent(1);
  leaves.push({ d: leaf(tip[0], tip[1], tx, ty, leafLen * 0.55, leafLen * 0.2), outer: true });
  const mirrorPath = (d) => d.map(([cmd, ...xy]) => {
    const out = [cmd];
    for (let i = 0; i < xy.length; i += 2) out.push(...mx([xy[i], xy[i + 1]]));
    return out;
  });
  ops.push({ t: "path", d: stemPath, stroke: C.goldDark, lw: stem, cap: "round" });
  for (const l of leaves) {
    ops.push({ t: "path", d: mirrorPath(l.d), fill: l.outer ? C.goldLight : C.gold, stroke: C.goldDark, lw: 0.35 });
  }
}

function starPath(cx, cy, points, outer, inner, rot = -Math.PI / 2) {
  const d = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i * Math.PI) / points;
    d.push([i === 0 ? "M" : "L", cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  d.push(["Z"]);
  return d;
}

/** The four-pointed North Star of the seal: long vertical points, shorter horizontal ones, small diagonals. */
function northStar(cx, cy, v, h, diag, inner) {
  const pts = [];
  for (let i = 0; i < 8; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 4;
    const r = i % 4 === 0 ? v : i % 2 === 0 ? h : diag;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    const b = a + Math.PI / 8;
    pts.push([cx + inner * Math.cos(b), cy + inner * Math.sin(b)]);
  }
  return [["M", ...pts[0]], ...pts.slice(1).map((p) => ["L", ...p]), ["Z"]];
}

/** Text along a circle, centred at angle `at` (radians, y down). Upright on top (clockwise) or at the bottom. */
function arcText(ops, text, font, size, cs, cx, cy, r, at, bottom, color) {
  const codes = winAnsi(text);
  const widths = codes.map((c) => (charWidth(font, c) / 1000) * size);
  const total = widths.reduce((a, b) => a + b, 0) + cs * (codes.length - 1);
  let s = -total / 2;
  const chars = [...String(text).normalize("NFC")];
  chars.forEach((ch, i) => {
    const mid = s + widths[i] / 2;
    const phi = bottom ? at - mid / r : at + mid / r;
    const rot = bottom ? phi - Math.PI / 2 : phi + Math.PI / 2;
    const px = cx + r * Math.cos(phi);
    const py = cy + r * Math.sin(phi);
    const x = px - (widths[i] / 2) * Math.cos(rot);
    const y = py - (widths[i] / 2) * Math.sin(rot);
    ops.push({ t: "text", s: ch, f: font, size, x, y, color, cs: 0, rot, w: widths[i] });
    s += widths[i] + cs;
  });
}

// ------------------------------------------------------------------------------------------------ layout
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
export function longDate(isoDate) {
  const [y, m, d] = String(isoDate).slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

const FONT_STACK_SERIF = "'Times New Roman', Times, 'Liberation Serif', 'Nimbus Roman', serif";
export const SCRIPT_FONTS = ["Snell Roundhand", "Apple Chancery", "Segoe Script", "Lucida Handwriting", "URW Chancery L",
  "Z003", "Brush Script MT"];

/** Splits a name over two lines at the space nearest the middle, or returns it whole. */
function splitName(name) {
  const spaces = [];
  for (let i = 0; i < name.length; i += 1) if (name[i] === " ") spaces.push(i);
  if (!spaces.length) return [name];
  const mid = name.length / 2;
  const at = spaces.reduce((b, i) => (Math.abs(i - mid) < Math.abs(b - mid) ? i : b));
  return [name.slice(0, at), name.slice(at + 1)];
}

/**
 * The certificate as a list of drawing operations (points, origin top left).
 * cert: an issued credential, as the server gives it (certificateData in worker/academy/api.js).
 * opts.name: how to draw the name:
 *   { text }                                    Times Bold Italic text (the server's PDF; Windows-1252 names only)
 *   { text, script: { family, widthAt1 } }      script lettering as SVG text (the preview)
 *   { text, image: { widthAt1 } }               an image drawn by the browser in script lettering (downloaded PDF)
 *   text "" leaves a line to write the name by hand.
 * opts.signature: { width, height } when an approved signature image is supplied.
 */
export function layout(cert, opts = {}) {
  const ops = [];
  const preview = cert.environment !== "production";
  const begin = (tag, extra = {}) => ops.push({ t: "begin", tag, ...extra });
  const end = () => ops.push({ t: "end" });
  const text = (s, font, size, x, y, color = C.ink, cs = 0, align = "center", maxWidth = Infinity) => {
    let sz = size;
    let sp = cs;
    let w = measure(font, sz, s, sp);
    if (w > maxWidth) {
      const f = maxWidth / w;
      sz *= f;
      sp *= f;
      w = maxWidth;
    }
    const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    ops.push({ t: "text", s, f: font, size: sz, x: left, y, color, cs: sp, w });
    return { x: left, w, size: sz };
  };
  const line = (x1, y1, x2, y2, color, lw) => ops.push({ t: "path", d: [["M", x1, y1], ["L", x2, y2]], stroke: color, lw, cap: "round" });

  // Paper, frame and corner guilloche: decoration, skipped by assistive technology.
  begin("Artifact");
  ops.push({ t: "path", d: [["M", 0, 0], ["L", W, 0], ["L", W, H], ["L", 0, H], ["Z"]], fill: C.white });
  if (preview) {
    const s = "PRIVATE PREVIEW";
    const size = 70;
    const w = measure("TB", size, s, 4);
    const rot = -0.38;
    const cap = 0.662 * size;
    const ox = CX - (w / 2) * Math.cos(rot) - (cap / 2) * Math.sin(rot);
    const oy = 322 - (w / 2) * Math.sin(rot) + (cap / 2) * Math.cos(rot);
    ops.push({ t: "text", s, f: "TB", size, x: ox, y: oy, color: C.navy, cs: 4, rot, w, alpha: 0.045 });
  }
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const ox = sx > 0 ? 16 : W - 16;
    const oy = sy > 0 ? 16 : H - 16;
    for (let k = 0; k < 12; k += 1) {
      const r0 = 54 + k * 4;
      const tmin = Math.asin(24 / r0);
      const d = [];
      const steps = 36;
      for (let j = 0; j <= steps; j += 1) {
        const th = tmin + ((Math.PI / 2 - 2 * tmin) * j) / steps;
        const r = r0 + 2.2 * Math.sin(9 * th + k * 0.9);
        d.push([j === 0 ? "M" : "L", ox + sx * r * Math.cos(th), oy + sy * r * Math.sin(th)]);
      }
      ops.push({ t: "path", d, stroke: C.line, lw: 0.3 });
    }
  }
  ops.push({ t: "path", d: [...framePath(16, 30), ...framePath(26, 40)], fill: C.navy, evenOdd: true });
  ops.push({ t: "path", d: framePath(31, 45), stroke: C.gold, lw: 1.4 });
  ops.push({ t: "path", d: framePath(35, 49), stroke: C.navy, lw: 0.5 });
  if (preview) {
    const s = "PRIVATE PREVIEW \u00B7 NOT AN ISSUED CREDENTIAL \u00B7 NOT FOR USE";
    text(s, "TB", 6.4, CX, 593.3, C.white, 1.6);
  }
  end();

  // Top left: the company's name.
  begin("P", { actual: "AUTONUITY\u2122" });
  // One line since the rename to AUTONUITY (Dec 12, 2026), centred in the band the former two-line name filled, with a
  // raised TM as the former name had: the founder chose ™ on Dec 12, 2026 (® only once a registration is granted).
  const au = measure("TB", 17, "AUTONUITY", 4.2);
  const tm = measure("TB", 7.4, "TM", 0.4);
  const aux = 200 - (au + 2.3 + tm) / 2;
  ops.push({ t: "text", s: "AUTONUITY", f: "TB", size: 17, x: aux, y: 92, color: C.ink, cs: 4.2, w: au });
  ops.push({ t: "text", s: "TM", f: "TB", size: 7.4, x: aux + au + 2.3, y: 83.5, color: C.ink, cs: 0.4, w: tm });
  end();
  begin("Artifact");
  line(122, 116, 278, 116, C.gold, 1.1);
  end();

  // The crest: laurels, the shield with the official North Star logo, and the ribbon.
  begin("Figure", { alt: "The AUTONUITY Academy crest: the North Star logo on a navy shield framed in gold, with gold laurels and a ribbon reading AUTONUITY Academy." });
  laurel(ops, [373, 140], [327, 50], 21, 8, 19);
  laurel(ops, [373, 140], [327, 50], 21, 8, 19, CX);
  ops.push({ t: "path", d: shieldPath(CX, 37, 92, 109), fill: C.gold, stroke: C.goldDark, lw: 0.6 });
  ops.push({ t: "path", d: shieldPath(CX, 41, 85, 101), fill: C.navy });
  const inner = shieldPath(CX, 43.5, 80, 96);
  if (opts.logo !== false) ops.push({ t: "image", id: "logo", x: CX - 46, y: 40, w: 92, h: 92, clip: inner });
  ops.push({ t: "path", d: inner, stroke: C.goldLight, lw: 0.5 });
  // The arched ribbon across the bottom of the shield.
  const rb = 250;
  const rcy = 134 + rb;
  const span = Math.asin(82 / rb);
  const a0 = -Math.PI / 2 - span;
  const a1 = -Math.PI / 2 + span;
  for (const side of [-1, 1]) {
    const a = side < 0 ? a0 : a1;
    // Outward along the arc from the ribbon's end (tdx, tdy), and away from the arc's centre (nx, ny).
    const ex = CX + rb * Math.cos(a);
    const ey = rcy + rb * Math.sin(a);
    const tdx = side < 0 ? Math.sin(a) : -Math.sin(a);
    const tdy = side < 0 ? -Math.cos(a) : Math.cos(a);
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    const p = (s, h) => [ex + tdx * s + nx * h, ey + tdy * s + ny * h];
    ops.push({ t: "path", d: [["M", ...p(-8, 3)], ["L", ...p(17, 3)], ["L", ...p(11, -5.5)], ["L", ...p(17, -14)],
      ["L", ...p(-8, -14)], ["Z"]], fill: C.fold, stroke: C.gold, lw: 0.6 });
    ops.push({ t: "path", d: [["M", ...p(0, -9)], ["L", ...p(-8, -14)], ["L", ...p(-8, -9)], ["Z"]], fill: C.fold });
  }
  ops.push({ t: "path", d: [["M", CX + (rb + 9) * Math.cos(a0), rcy + (rb + 9) * Math.sin(a0)], ...arcSegs(CX, rcy, rb + 9, a0, a1),
    ["L", CX + (rb - 9) * Math.cos(a1), rcy + (rb - 9) * Math.sin(a1)], ...arcSegs(CX, rcy, rb - 9, a1, a0), ["Z"]],
  fill: C.navy, stroke: C.gold, lw: 1 });
  arcText(ops, "AUTONUITY ACADEMY", "TB", 9.6, 1.5, CX, rcy, rb - 3.3, -Math.PI / 2, false, C.goldLight);
  end();

  // Top right: the motto, the official slogan (content/academy/academy.json). Each sentence is a group of lines no
  // wider than the gold rule below it; the block keeps the approved position, balanced with the name at top left.
  const motto = String(cert.tagline || "Understand. Question. Use thoughtfully.");
  const mottoGroups = motto.toUpperCase().split(/(?<=\.)\s+/).filter(Boolean).map((sentence) => {
    const group = [];
    for (const word of sentence.split(/\s+/)) {
      const last = group.length ? group[group.length - 1] : null;
      if (last !== null && measure("TB", 9.6, `${last} ${word}`, 2.3) <= 156) group[group.length - 1] = `${last} ${word}`;
      else group.push(word);
    }
    return group;
  });
  const mottoYs = [];
  for (const [g, group] of mottoGroups.entries()) {
    for (let i = 0; i < group.length; i += 1) {
      mottoYs.push(mottoYs.length ? mottoYs[mottoYs.length - 1] + (i === 0 && g > 0 ? 16 : 13) : 0);
    }
  }
  const mottoTop = 85 - mottoYs[mottoYs.length - 1] / 2;
  begin("P", { actual: motto });
  mottoGroups.flat().forEach((l, i) => text(l, "TB", 9.6, 592, mottoTop + mottoYs[i], C.ink, 2.3, "center", 156));
  end();
  begin("Artifact");
  line(514, 116, 670, 116, C.gold, 1.1);
  end();

  // Title, in small capitals.
  const title = cert.title || "Certificate of Achievement";
  begin("H1", { actual: title });
  const words = title.toUpperCase().split(" ");
  const runs = [];
  words.forEach((word, wi) => {
    if (wi) runs.push({ s: " ", size: 30 });
    if (word === "OF") runs.push({ s: word, size: 23 });
    else {
      runs.push({ s: word[0], size: 39 });
      runs.push({ s: word.slice(1), size: 30 });
    }
  });
  const cs = 1;
  const total = runs.reduce((s, r) => s + measure("TB", r.size, r.s, cs) + cs, -cs);
  let x = CX - total / 2;
  for (const r of runs) {
    const w = measure("TB", r.size, r.s, cs);
    if (r.s.trim()) ops.push({ t: "text", s: r.s, f: "TB", size: r.size, x, y: 198, color: C.ink, cs, w });
    x += w + cs;
  }
  end();

  // The founder renamed the Academy AUTONUITY Academy on Dec 12, 2026: on the certificate first, then across the site.
  begin("P", { actual: cert.academy || "AUTONUITY Academy" });
  const nsa = text("AUTONUITY ACADEMY", "TB", 13, CX, 222, C.ink, 6.2);
  end();
  begin("Artifact");
  line(170, 217.5, nsa.x - 16, 217.5, C.gold, 0.9);
  line(nsa.x + nsa.w + 16, 217.5, W - 170, 217.5, C.gold, 0.9);
  end();

  begin("P");
  text("This is to certify that", "TI", 13.5, CX, 248, C.ink, 0.4);
  end();

  // The learner's name.
  const nameOpt = opts.name || { text: cert.name || "" };
  const name = String(nameOpt.text || "").normalize("NFC").trim();
  let nameBox = null;
  if (!name) {
    begin("Artifact");
    line(236, 298, W - 236, 298, C.goldLight, 0.9);
    end();
  } else {
    const maxW = 440;
    const widthAt1 = nameOpt.script ? nameOpt.script.widthAt1 : nameOpt.image ? nameOpt.image.widthAt1
      : (s) => measure("TBI", 1, s, 0);
    let lines = [name];
    let size = Math.min(46, maxW / widthAt1(name));
    if (size < 22) {
      const two = splitName(name);
      if (two.length === 2) {
        lines = two;
        size = Math.min(26, maxW / Math.max(...two.map(widthAt1)));
      }
    }
    const baselines = lines.length === 1 ? [296] : [284, 284 + size * 1.02];
    if (nameOpt.image) {
      const wmax = Math.max(...lines.map((l) => widthAt1(l) * size));
      const top = baselines[0] - size * 1.05;
      const bottom = baselines[baselines.length - 1] + size * 0.45;
      nameBox = { x: CX - wmax / 2 - size * 0.4, y: top, w: wmax + size * 0.8, h: bottom - top, size,
        lines: lines.map((l, i) => ({ text: l, baseline: baselines[i] - top })) };
      begin("P", { actual: name });
      ops.push({ t: "image", id: "name", x: nameBox.x, y: nameBox.y, w: nameBox.w, h: nameBox.h });
      end();
    } else {
      begin("P");
      lines.forEach((l, i) => {
        if (nameOpt.script) {
          ops.push({ t: "text", s: l, f: "script", family: nameOpt.script.family, size, x: CX, y: baselines[i], color: C.ink, anchor: "middle" });
        } else text(l, "TBI", size, CX, baselines[i], C.ink, 0.3, "center", maxW);
      });
      end();
    }
  }

  const achievement = cert.type === "achievement";
  begin("P");
  text(achievement ? "has successfully completed the educational programme and assessment in"
    : "has successfully completed the educational programme in", "TI", 12.5, CX, 327, C.ink, 0.35, "center", 470);
  end();
  begin("P", { actual: "AUTONUITY" });
  text("AUTONUITY", "TB", 30, CX, 361, C.ink, 3.4);
  end();

  // The programme banner.
  begin("Artifact");
  ops.push({ t: "path", d: [["M", 222, 370], ["L", 570, 370], ["L", 558, 382], ["L", 570, 394], ["L", 222, 394], ["L", 234, 382], ["Z"]],
    fill: C.navy, stroke: C.gold, lw: 1.1 });
  line(244, 373.2, 548, 373.2, C.gold, 0.4);
  line(244, 390.8, 548, 390.8, C.gold, 0.4);
  end();
  const programme = String(cert.programme_title || "").toUpperCase();
  begin("P", { actual: cert.programme_title });
  text(programme, "TB", 15, CX, 387.2, C.cream, 3.6, "center", 300);
  end();
  if (cert.audience) {
    begin("P");
    text(String(cert.audience).replace(/(\d+) to (\d+)/, "$1 \u2013 $2"), "TI", 12, CX, 412, C.ink, 0.3);
    end();
  }
  if (cert.statement) {
    begin("P");
    const st = wrap("TI", 11.6, cert.statement, 470, 0.25).slice(0, 3);
    st.forEach((l, i) => text(l, "TI", 11.6, CX, 431 + i * 15, C.ink, 0.25, "center", 470));
    end();
  }

  // Mid laurels.
  begin("Artifact");
  laurel(ops, [166, 404], [110, 292], 26, 8, 25);
  laurel(ops, [166, 404], [110, 292], 26, 8, 25, CX);
  end();

  // The seal.
  const sx = 146;
  const sy = 494;
  begin("Figure", { alt: "Gold seal of AUTONUITY Academy." });
  const teeth = [];
  for (let i = 0; i < 128; i += 1) {
    const r = i % 2 === 0 ? 48 : 45.6;
    const a = (i * Math.PI) / 64;
    teeth.push([i === 0 ? "M" : "L", sx + r * Math.cos(a), sy + r * Math.sin(a)]);
  }
  teeth.push(["Z"]);
  ops.push({ t: "path", d: teeth, fill: C.gold, stroke: C.goldDark, lw: 0.4 });
  ops.push({ t: "path", d: circle(sx, sy, 44.4), fill: C.goldLight, stroke: C.goldDark, lw: 0.5 });
  ops.push({ t: "path", d: circle(sx, sy, 41.6), fill: C.navy });
  ops.push({ t: "path", d: circle(sx, sy, 27.4), stroke: C.goldLight, lw: 0.6 });
  arcText(ops, "AUTONUITY\u2122", "TB", 6.2, 0.8, sx, sy, 32.4, -Math.PI / 2, false, C.goldLight);
  arcText(ops, "ACADEMY", "TB", 6.2, 2.4, sx, sy, 36.6, Math.PI / 2, true, C.goldLight);
  ops.push({ t: "path", d: starPath(sx - 34.5, sy, 5, 2.6, 1.05, -Math.PI / 2), fill: C.goldLight });
  ops.push({ t: "path", d: starPath(sx + 34.5, sy, 5, 2.6, 1.05, -Math.PI / 2), fill: C.goldLight });
  laurel(ops, [sx - 4, sy + 20], [sx - 20, sy - 9], 5, 4, 7.5, null, 0.7);
  laurel(ops, [sx - 4, sy + 20], [sx - 20, sy - 9], 5, 4, 7.5, sx, 0.7);
  ops.push({ t: "path", d: northStar(sx, sy - 1, 17, 12, 5.5, 2.4), fill: C.goldLight, stroke: C.goldDark, lw: 0.35 });
  ops.push({ t: "path", d: circle(sx, sy - 1, 1.5), fill: C.white });
  end();

  // The founder line. The signature itself appears only from an approved signature file.
  begin("Artifact");
  line(208, 498, 334, 498, C.gold, 0.8);
  end();
  if (opts.signature) {
    const sw = Math.min(118, (opts.signature.width / opts.signature.height) * 40);
    begin("Figure", { alt: `Signature of ${cert.founder_name}` });
    ops.push({ t: "image", id: "signature", x: 271 - sw / 2, y: 457, w: sw, h: 40 });
    end();
  }
  begin("P", { actual: `${cert.founder_name}, ${cert.founder_title}, AUTONUITY\u2122` });
  text(String(cert.founder_name || "").toUpperCase(), "TB", 10.4, 271, 512, C.ink, 2.4, "center", 150);
  text(String(cert.founder_title || "").toUpperCase(), "TR", 7.6, 271, 523, C.ink, 1.8);
  text("AUTONUITY\u2122", "TR", 7.6, 271, 533.5, C.ink, 1.5);
  end();

  begin("Artifact");
  line(364, 462, 364, 538, C.gold, 0.8);
  line(598, 462, 598, 538, C.gold, 0.8);
  end();

  // Dates, curriculum version and the credential ID.
  const rows = [
    ["Completion Date:", longDate(cert.completed_on)],
    ["Issue Date:", longDate(cert.issued_on)],
    ["Curriculum Version:", `v${cert.version}`],
    ["Credential ID:", cert.id],
  ];
  const labelW = Math.max(...rows.map(([l]) => measure("TB", 9.4, l, 0.2)));
  begin("P");
  rows.forEach(([label, value], i) => {
    const y = 478 + i * 15;
    text(label, "TB", 9.4, 380, y, C.ink, 0.2, "left");
    text(value, "TR", 9.4, 380 + labelW + 6, y, C.ink, 0.2, "left", 586 - (380 + labelW + 6));
  });
  end();

  // The QR code, linking to the verification page.
  const qr = qrMatrix(cert.verify_url);
  const qsize = 56;
  const qx = 614;
  const qy = 460;
  const m = qsize / qr.length;
  begin("Figure", { alt: `QR code that opens the verification page for credential ${cert.id}.` });
  const d = [];
  qr.forEach((row, y) => {
    let runStart = -1;
    for (let xx = 0; xx <= row.length; xx += 1) {
      if (xx < row.length && row[xx]) { if (runStart < 0) runStart = xx; } else if (runStart >= 0) {
        d.push(["M", qx + runStart * m, qy + y * m], ["L", qx + xx * m, qy + y * m], ["L", qx + xx * m, qy + (y + 1) * m],
          ["L", qx + runStart * m, qy + (y + 1) * m], ["Z"]);
        runStart = -1;
      }
    }
  });
  ops.push({ t: "path", d, fill: C.navy, crisp: true });
  end();
  begin("P", { actual: "Verify credential" });
  text("VERIFY", "TB", 6.9, qx + qsize / 2, 526, C.ink, 1.3);
  text("CREDENTIAL", "TB", 6.9, qx + qsize / 2, 534.5, C.ink, 1.3);
  end();

  // The disclaimer: not a degree, licence or regulatory qualification.
  begin("P");
  const disclaimer = String(cert.disclaimer || "");
  const parts = disclaimer.split(/(?<=\.)\s+/).filter(Boolean);
  const dl = parts.length === 2 ? parts : wrap("TI", 8.3, disclaimer, 560);
  dl.slice(0, 3).forEach((l, i) => text(l, "TI", 8.3, CX, 554 + i * 10.5, C.ink, 0.15, "center", 600));
  end();

  const docTitle = `${title}: ${cert.programme_title} (${cert.id})`;
  return { width: W, height: H, title: docTitle, lang: "en-CA", ops, nameBox,
    links: [{ x: qx - 4, y: qy - 4, w: qsize + 8, h: qsize + 8, url: cert.verify_url, alt: `Verify credential ${cert.id}` }],
    subject: `${cert.academy || "AUTONUITY Academy"}: ${title}, ${cert.programme_title}` };
}

// ------------------------------------------------------------------------------------------------ SVG
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function svgPath(d) {
  return d.map(([cmd, ...n]) => cmd + n.map(r3).join(" ")).join("");
}

/** The certificate as an SVG document (string). assets.logo.url / assets.signature.url: image addresses. */
export function toSVG(doc, assets = {}) {
  const id = assets.idPrefix || `nsa${Math.floor(Math.random() * 1e9).toString(36)}`;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${doc.width} ${doc.height}" role="img" aria-labelledby="${id}-t">`,
    `<title id="${id}-t">${esc(doc.title)}</title>`];
  let clip = 0;
  for (const op of doc.ops) {
    if (op.t === "path") {
      const a = [`d="${svgPath(op.d)}"`, `fill="${op.fill || "none"}"`];
      if (op.stroke) a.push(`stroke="${op.stroke}"`, `stroke-width="${op.lw || 1}"`);
      if (op.cap) a.push(`stroke-linecap="${op.cap}"`);
      if (op.evenOdd) a.push('fill-rule="evenodd"');
      if (op.crisp) a.push('shape-rendering="crispEdges"');
      if (op.alpha) a.push(`opacity="${op.alpha}"`);
      out.push(`<path ${a.join(" ")}/>`);
    } else if (op.t === "text") {
      const a = [`x="${r3(op.x)}"`, `y="${r3(op.y)}"`, `font-size="${r3(op.size)}"`, `fill="${op.color}"`];
      if (op.f === "script") {
        a.push(`font-family="${esc(op.family)}"`, 'text-anchor="middle"');
      } else {
        a.push(`font-family="${FONT_STACK_SERIF}"`);
        if (op.f === "TB" || op.f === "TBI") a.push('font-weight="700"');
        if (op.f === "TI" || op.f === "TBI") a.push('font-style="italic"');
        if (op.w && [...op.s].length > 1) a.push(`textLength="${r3(op.w)}"`, 'lengthAdjust="spacing"');
      }
      if (op.rot) a.push(`transform="rotate(${r3((op.rot * 180) / Math.PI)} ${r3(op.x)} ${r3(op.y)})"`);
      if (op.alpha) a.push(`opacity="${op.alpha}"`);
      out.push(`<text ${a.join(" ")} xml:space="preserve">${esc(op.s)}</text>`);
    } else if (op.t === "image") {
      const asset = assets[op.id];
      if (!asset || !asset.url) continue;
      let attr = "";
      if (op.clip) {
        clip += 1;
        out.push(`<clipPath id="${id}-c${clip}"><path d="${svgPath(op.clip)}"/></clipPath>`);
        attr = ` clip-path="url(#${id}-c${clip})"`;
      }
      out.push(`<image href="${esc(asset.url)}" x="${r3(op.x)}" y="${r3(op.y)}" width="${r3(op.w)}" height="${r3(op.h)}" preserveAspectRatio="xMidYMid meet"${attr}/>`);
    }
  }
  out.push("</svg>");
  return out.join("");
}

// ------------------------------------------------------------------------------------------------ PDF
const enc = new TextEncoder();

/** Width, height and colour components of a JPEG, read from its frame header. */
export function jpegInfo(bytes) {
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xFF) { i += 1; continue; }
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], components: bytes[i + 9] };
    }
    i += 2 + len;
  }
  throw new Error("Not a JPEG image.");
}

export async function flate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function rgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => r3(v / 255)).join(" ");
}

function pdfStr(codes) {
  let s = "(";
  for (const c of codes) {
    if (c === 0x28 || c === 0x29 || c === 0x5C) s += `\\${String.fromCharCode(c)}`;
    else if (c < 32 || c > 126) s += `\\${c.toString(8).padStart(3, "0")}`;
    else s += String.fromCharCode(c);
  }
  return `${s})`;
}

/** A PDF text string: UTF-16BE with a byte order mark, as hex, so any name or title survives. */
function pdfText(s) {
  let hex = "FEFF";
  for (let i = 0; i < s.length; i += 1) hex += s.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

const DESCRIPTORS = {
  TR: "/Flags 34 /FontBBox [-168 -218 1000 898] /ItalicAngle 0 /Ascent 683 /Descent -217 /CapHeight 662 /XHeight 450 /StemV 84",
  TB: "/Flags 262178 /FontBBox [-168 -218 1000 935] /ItalicAngle 0 /Ascent 683 /Descent -217 /CapHeight 676 /XHeight 461 /StemV 139",
  TI: "/Flags 98 /FontBBox [-169 -217 1010 883] /ItalicAngle -15.5 /Ascent 683 /Descent -217 /CapHeight 653 /XHeight 441 /StemV 76",
  TBI: "/Flags 262242 /FontBBox [-200 -218 996 921] /ItalicAngle -15 /Ascent 683 /Descent -217 /CapHeight 669 /XHeight 462 /StemV 121",
};

/**
 * The certificate as a PDF (Uint8Array).
 * assets.logo:      { bytes } the official logo JPEG, embedded as it is (DCTDecode)
 * assets.name:      { width, height, rgba } the name drawn by the browser, when the layout used opts.name.image
 * assets.signature: { width, height, rgba } an approved signature image, when one exists
 */
export async function toPDF(doc, assets = {}, meta = {}) {
  const n = (v) => r3(v).toString();
  const Y = (y) => n(doc.height - y);
  const cmds = [];
  const struct = [];
  let mcid = 0;
  const fonts = new Set();
  const alphaUsed = new Set();
  const images = new Map();
  const pathOps = (d) => d.map(([cmd, ...xy]) => {
    if (cmd === "M") return `${n(xy[0])} ${Y(xy[1])} m`;
    if (cmd === "L") return `${n(xy[0])} ${Y(xy[1])} l`;
    if (cmd === "C") return `${n(xy[0])} ${Y(xy[1])} ${n(xy[2])} ${Y(xy[3])} ${n(xy[4])} ${Y(xy[5])} c`;
    return "h";
  }).join(" ");
  for (const op of doc.ops) {
    if (op.t === "begin") {
      if (op.tag === "Artifact") cmds.push("/Artifact BMC");
      else {
        struct.push({ tag: op.tag, alt: op.alt, actual: op.actual, mcid });
        cmds.push(`/${op.tag} <</MCID ${mcid}>> BDC`);
        mcid += 1;
      }
    } else if (op.t === "end") cmds.push("EMC");
    else if (op.t === "path") {
      const parts = ["q"];
      if (op.alpha) { alphaUsed.add(op.alpha); parts.push(`/GA${String(op.alpha).replace(".", "_")} gs`); }
      if (op.fill) parts.push(`${rgb(op.fill)} rg`);
      if (op.stroke) parts.push(`${rgb(op.stroke)} RG ${n(op.lw || 1)} w`, op.cap === "round" ? "1 J 1 j" : "0 J 1 j");
      parts.push(pathOps(op.d));
      parts.push(op.fill && op.stroke ? (op.evenOdd ? "B*" : "B") : op.fill ? (op.evenOdd ? "f*" : "f") : "S");
      parts.push("Q");
      cmds.push(parts.join(" "));
    } else if (op.t === "text") {
      if (op.f === "script") continue; // SVG only
      const codes = winAnsi(op.s);
      if (!codes) throw new Error("Text outside Windows-1252 cannot be drawn with the PDF standard fonts.");
      fonts.add(op.f);
      const c = op.rot ? Math.cos(op.rot) : 1;
      const s = op.rot ? Math.sin(op.rot) : 0;
      const gs = op.alpha ? (alphaUsed.add(op.alpha), `/GA${String(op.alpha).replace(".", "_")} gs `) : "";
      cmds.push(`q ${gs}BT /${op.f} ${n(op.size)} Tf ${n(op.cs || 0)} Tc ${rgb(op.color)} rg ${n(c)} ${n(-s)} ${n(s)} ${n(c)} ${n(op.x)} ${Y(op.y)} Tm ${pdfStr(codes)} Tj ET Q`);
    } else if (op.t === "image") {
      const asset = assets[op.id];
      if (!asset) continue;
      const name = `Im${op.id}`;
      images.set(op.id, { name, asset });
      const clip = op.clip ? `${pathOps(op.clip)} W n ` : "";
      cmds.push(`q ${clip}${n(op.w)} 0 0 ${n(op.h)} ${n(op.x)} ${Y(op.y + op.h)} cm /${name} Do Q`);
    }
  }

  // Objects. 1 catalog, 2 pages, 3 page, 4 contents; the rest are numbered as they are added.
  const objs = [null, null, null, null, null];
  const add = (body) => { objs.push(body); return objs.length - 1; };
  const content = await flate(enc.encode(cmds.join("\n")));
  objs[4] = { dict: `/Length ${content.length} /Filter /FlateDecode`, stream: content };
  const fontRefs = [];
  for (const f of FONT_ORDER.filter((k) => fonts.has(k))) {
    const widths = [];
    for (let c = 32; c <= 255; c += 1) widths.push(charWidth(f, c));
    const desc = add(`<< /Type /FontDescriptor /FontName /${FONTS[f]} ${DESCRIPTORS[f]} >>`);
    const ref = add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS[f]} /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${widths.join(" ")}] /FontDescriptor ${desc} 0 R >>`);
    fontRefs.push(`/${f} ${ref} 0 R`);
  }
  const imageRefs = [];
  for (const [, { name, asset }] of images) {
    let ref;
    if (asset.bytes) {
      const info = jpegInfo(asset.bytes);
      const cs = info.components === 1 ? "/DeviceGray" : info.components === 4 ? "/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]" : "/DeviceRGB";
      ref = add({ dict: `/Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${asset.bytes.length}`, stream: asset.bytes });
    } else {
      const px = asset.width * asset.height;
      const rgbBytes = new Uint8Array(px * 3);
      const alpha = new Uint8Array(px);
      for (let i = 0; i < px; i += 1) {
        rgbBytes[i * 3] = asset.rgba[i * 4];
        rgbBytes[i * 3 + 1] = asset.rgba[i * 4 + 1];
        rgbBytes[i * 3 + 2] = asset.rgba[i * 4 + 2];
        alpha[i] = asset.rgba[i * 4 + 3];
      }
      const a = await flate(alpha);
      const smask = add({ dict: `/Type /XObject /Subtype /Image /Width ${asset.width} /Height ${asset.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${a.length}`, stream: a });
      const c = await flate(rgbBytes);
      ref = add({ dict: `/Type /XObject /Subtype /Image /Width ${asset.width} /Height ${asset.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${smask} 0 R /Filter /FlateDecode /Length ${c.length}`, stream: c });
    }
    imageRefs.push(`/${name} ${ref} 0 R`);
  }
  const gsRefs = [...alphaUsed].map((a) => `/GA${String(a).replace(".", "_")} ${add(`<< /Type /ExtGState /ca ${a} /CA ${a} >>`)} 0 R`);

  // Tags: the reading order and the alternative text.
  const structRoot = add(null);
  const docElem = add(null);
  const elems = struct.map((s) => add(`<< /Type /StructElem /S /${s.tag} /P ${docElem} 0 R /Pg 3 0 R /K ${s.mcid}${s.alt ? ` /Alt ${pdfText(s.alt)}` : ""}${s.actual ? ` /ActualText ${pdfText(s.actual)}` : ""} >>`));
  const annots = [];
  const linkElems = [];
  (doc.links || []).forEach((l, i) => {
    const annot = add(null);
    const elem = add(`<< /Type /StructElem /S /Link /P ${docElem} 0 R /Pg 3 0 R /K << /Type /OBJR /Obj ${annot} 0 R /Pg 3 0 R >> /Alt ${pdfText(l.alt)} >>`);
    objs[annot] = `<< /Type /Annot /Subtype /Link /Rect [${n(l.x)} ${Y(l.y + l.h)} ${n(l.x + l.w)} ${Y(l.y)}] /Border [0 0 0] /Contents ${pdfText(l.alt)} /StructParent ${i + 1} /A << /S /URI /URI ${pdfStr(Array.from(enc.encode(l.url)))} >> >>`;
    annots.push(annot);
    linkElems.push(elem);
  });
  objs[docElem] = `<< /Type /StructElem /S /Document /P ${structRoot} 0 R /K [${[...elems, ...linkElems].map((e) => `${e} 0 R`).join(" ")}] /Lang (${doc.lang}) >>`;
  const nums = [`0 [${elems.map((e) => `${e} 0 R`).join(" ")}]`, ...linkElems.map((e, i) => `${i + 1} ${e} 0 R`)];
  objs[structRoot] = `<< /Type /StructTreeRoot /K ${docElem} 0 R /ParentTree << /Nums [${nums.join(" ")}] >> /ParentTreeNextKey ${linkElems.length + 1} >>`;

  const now = meta.date ? new Date(meta.date) : new Date();
  const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const xmp = enc.encode(`<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(doc.title)}</rdf:li></rdf:Alt></dc:title>
<dc:creator><rdf:Seq><rdf:li>AUTONUITY</rdf:li></rdf:Seq></dc:creator>
<dc:language><rdf:Bag><rdf:li>${doc.lang}</rdf:li></rdf:Bag></dc:language>
<pdf:Producer>AUTONUITY Academy</pdf:Producer><xmp:CreateDate>${now.toISOString().slice(0, 19)}Z</xmp:CreateDate>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`);
  const metadata = add({ dict: `/Type /Metadata /Subtype /XML /Length ${xmp.length}`, stream: xmp });
  const info = add(`<< /Title ${pdfText(doc.title)} /Author ${pdfText("AUTONUITY")} /Subject ${pdfText(doc.subject || doc.title)} /Creator ${pdfText("AUTONUITY Academy")} /Producer ${pdfText("AUTONUITY Academy")} /CreationDate (D:${stamp}Z) >>`);
  objs[1] = `<< /Type /Catalog /Pages 2 0 R /StructTreeRoot ${structRoot} 0 R /MarkInfo << /Marked true >> /Lang (${doc.lang}) /Metadata ${metadata} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`;
  objs[2] = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
  objs[3] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${doc.width} ${doc.height}] /Resources << /Font << ${fontRefs.join(" ")} >>${imageRefs.length ? ` /XObject << ${imageRefs.join(" ")} >>` : ""}${gsRefs.length ? ` /ExtGState << ${gsRefs.join(" ")} >>` : ""} >> /Contents 4 0 R /StructParents 0 /Tabs /S${annots.length ? ` /Annots [${annots.map((a) => `${a} 0 R`).join(" ")}]` : ""} >>`;

  // Assemble the file.
  const chunks = [];
  let offset = 0;
  const push = (b) => { const u = typeof b === "string" ? enc.encode(b) : b; chunks.push(u); offset += u.length; };
  push(new Uint8Array([...enc.encode("%PDF-1.7\n%"), 0xE2, 0xE3, 0xCF, 0xD3, 0x0A])); // the binary marker line
  const xref = [0];
  for (let i = 1; i < objs.length; i += 1) {
    xref.push(offset);
    const o = objs[i];
    if (o && typeof o === "object") {
      push(`${i} 0 obj\n<< ${o.dict} >>\nstream\n`);
      push(o.stream);
      push("\nendstream\nendobj\n");
    } else push(`${i} 0 obj\n${o}\nendobj\n`);
  }
  const xrefAt = offset;
  const idBytes = crypto.getRandomValues(new Uint8Array(16));
  const fileId = Array.from(idBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  push(`xref\n0 ${objs.length}\n0000000000 65535 f \n${xref.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  push(`trailer\n<< /Size ${objs.length} /Root 1 0 R /Info ${info} 0 R /ID [<${fileId}> <${fileId}>] >>\nstartxref\n${xrefAt}\n%%EOF\n`);
  const out = new Uint8Array(offset);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** A file name for the certificate that holds no personal information. */
export function fileName(cert) {
  return `AUTONUITY-Academy-${String(cert.programme_title || "Certificate").replace(/[^A-Za-z0-9]+/g, "-")}-${cert.id}.pdf`;
}
