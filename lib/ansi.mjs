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

export function visibleLen(str) {
  return stripAnsi(str).length;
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

export function drawScreen(lines, height) {
  const maxLines = Math.max(1, height || (process.stdout.rows || 24));
  const rendered = lines.slice(0, maxLines).map((line) => `\x1b[2K${line}`);
  while (rendered.length < maxLines) rendered.push("\x1b[2K");
  process.stdout.write(`\x1b[H${rendered.join("\r\n")}`);
}
