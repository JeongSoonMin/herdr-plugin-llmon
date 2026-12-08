export const RESET = "\x1b[0m";
export const BOLD = "\x1b[1m";
export const DIM = "\x1b[2m";

export const FG = {
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  gray: "\x1b[90m",
  brightWhite: "\x1b[97m",
};

export const BG = {
  selected: "\x1b[48;5;237m",
};

const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stripAnsi(str) {
  return String(str ?? "").replace(ANSI_RE, "");
}

export function charWidth(cp) {
  if (cp === 0x200d || (cp >= 0x0300 && cp <= 0x036f) || (cp >= 0xfe00 && cp <= 0xfe0f)) {
    return 0;
  }
  if (
    cp === 0x26a1 ||
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe10 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function visibleLen(str) {
  let w = 0;
  for (const ch of stripAnsi(str)) {
    w += charWidth(ch.codePointAt(0));
  }
  return w;
}

export function truncateAnsi(str, maxWidth) {
  const s = String(str ?? "");
  if (maxWidth <= 0) return "";
  let out = "";
  let width = 0;
  let i = 0;
  let truncated = false;
  while (i < s.length) {
    if (s.charCodeAt(i) === 0x1b && s[i + 1] === "[") {
      let j = i + 2;
      while (j < s.length) {
        const code = s.charCodeAt(j);
        if (code >= 0x40 && code <= 0x7e) {
          j++;
          break;
        }
        j++;
      }
      out += s.slice(i, j);
      i = j;
      continue;
    }
    const cp = s.codePointAt(i);
    const chLen = cp > 0xffff ? 2 : 1;
    const w = charWidth(cp);
    if (width + w > maxWidth) {
      truncated = true;
      break;
    }
    out += s.slice(i, i + chLen);
    width += w;
    i += chLen;
  }
  return truncated ? `${out}${RESET}` : out;
}

export function truncatePlain(str, maxWidth) {
  const s = String(str ?? "");
  if (maxWidth <= 0) return "";
  if (s.length <= maxWidth) return s;
  if (maxWidth === 1) return "…";
  return `${s.slice(0, maxWidth - 1)}…`;
}

export function padRight(str, width) {
  const s = String(str ?? "");
  const len = visibleLen(s);
  if (len >= width) return s;
  return `${s}${" ".repeat(width - len)}`;
}

export function enterAltScreen() {
  process.stdout.write("\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H");
}

export function leaveAltScreen() {
  process.stdout.write("\x1b[0m\x1b[?25h\x1b[?1049l");
}

export function drawScreen(lines, height, width) {
  const maxLines = Math.max(1, height || (process.stdout.rows || 24));
  const maxCols = Math.max(1, width || (process.stdout.columns || 80));
  let out = "";
  for (let i = 0; i < maxLines; i++) {
    const line = i < lines.length ? truncateAnsi(lines[i], maxCols) : "";
    out += `\x1b[${i + 1};1H\x1b[2K${line}${RESET}`;
  }
  process.stdout.write(out);
}
