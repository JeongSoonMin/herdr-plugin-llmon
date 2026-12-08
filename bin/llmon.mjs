#!/usr/bin/env node
import process from "node:process";
import {
  BG,
  BOLD,
  DIM,
  FG,
  RESET,
  drawScreen,
  enterAltScreen,
  leaveAltScreen,
  padRight,
  truncateAnsi,
  truncatePlain,
} from "../lib/ansi.mjs";
import {
  PROVIDER_KINDS,
  PROVIDER_META,
  defaultEndpoints,
  loadConfig,
  makeCustomEndpointId,
  normalizeEndpointUrl,
  saveConfig,
} from "../lib/config.mjs";
import {
  formatBytes,
  formatContext,
  formatRemaining,
  pollAllEndpoints,
  pollEndpoint,
  unloadModel,
} from "../lib/providers.mjs";

const args = new Set(process.argv.slice(2));
const ONCE = args.has("--once");
const JSON_OUT = args.has("--json");
const COMPACT_ARG = args.has("--compact");
const UNLOAD_ALL = args.has("--unload-all");

const state = {
  config: { version: 1, endpoints: defaultEndpoints() },
  poll: {
    statuses: [],
    models: [],
    totalSizeBytes: 0,
    onlineCount: 0,
    enabledCount: 5,
    sampledAt: 0,
  },
  tab: "models", // "models" | "endpoints"
  selectedModelIdx: 0,
  selectedEpIdx: 0,
  intervalMs: 3000,
  paused: false,
  busy: false,
  statusMsg: null, // { level, text }
  prompt: null, // { kind: "confirm" | "input", ... }
  testResultById: {},
};

function badgeColor(kind) {
  if (kind === "ollama") return FG.blue;
  if (kind === "lmstudio") return FG.magenta;
  if (kind === "llamacpp") return FG.yellow;
  return FG.cyan;
}

function sizeColor(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return FG.gray;
  if (bytes >= 24 * 1024 ** 3) return FG.red;
  if (bytes >= 14 * 1024 ** 3) return FG.yellow;
  return FG.cyan;
}

function setStatus(level, text) {
  state.statusMsg = { level, text };
}

function clampSelection() {
  const mLen = state.poll.models.length;
  state.selectedModelIdx = mLen ? Math.max(0, Math.min(mLen - 1, state.selectedModelIdx)) : 0;
  const eLen = state.config.endpoints.length;
  state.selectedEpIdx = eLen ? Math.max(0, Math.min(eLen - 1, state.selectedEpIdx)) : 0;
}

async function refresh() {
  if (state.busy) return;
  state.busy = true;
  try {
    state.config = await loadConfig();
    state.poll = await pollAllEndpoints(state.config.endpoints, { timeoutMs: 2500 });
    clampSelection();
  } finally {
    state.busy = false;
  }
}

async function performUnloadOne(model) {
  const ep = state.config.endpoints.find((e) => e.id === model.endpointId);
  if (!ep) return;
  try {
    await unloadModel(model, ep, { timeoutMs: 6000 });
    await refresh();
    setStatus("success", `Unloaded ${model.displayName}`);
  } catch (err) {
    setStatus("error", `Unload failed: ${String(err?.message ?? err)}`);
  }
}

async function performUnloadAll() {
  const targets = state.poll.models.filter((m) => m.unloadable);
  let ok = 0;
  let fail = 0;
  let lastErr = "";
  for (const m of targets) {
    const ep = state.config.endpoints.find((e) => e.id === m.endpointId);
    if (!ep) continue;
    try {
      await unloadModel(m, ep, { timeoutMs: 6000 });
      ok++;
    } catch (err) {
      fail++;
      lastErr = String(err?.message ?? err);
    }
  }
  await refresh();
  if (fail === 0) setStatus("success", `Unloaded ${ok} model(s)`);
  else setStatus("error", `Unloaded ${ok}, ${fail} failed (${lastErr})`);
}

function buildLines(cols, rows) {
  const compact = COMPACT_ARG || cols < 60 || rows < 10;
  const showStrip = !compact && rows >= 12 && state.tab === "models";
  const count = state.poll.models.length;
  const totalMem = formatBytes(state.poll.totalSizeBytes);
  const summary = state.paused
    ? `${FG.yellow}${count} · paused${RESET}`
    : count > 0
      ? `${FG.green}${count} · ${totalMem}${RESET}`
      : state.poll.onlineCount > 0
        ? `${FG.green}idle${RESET}`
        : `${FG.gray}offline${RESET}`;

  const tabBar = compact
    ? ""
    : `  ${state.tab === "models" ? `${BOLD}${FG.cyan}[1:Models (${count})]${RESET}` : `${DIM}1:Models (${count})${RESET}`}  ${state.tab === "endpoints" ? `${BOLD}${FG.cyan}[2:Endpoints (${state.poll.onlineCount}/${state.poll.enabledCount})]${RESET}` : `${DIM}2:Endpoints (${state.poll.onlineCount}/${state.poll.enabledCount})${RESET}`}`;

  const lines = [
    `${BOLD}${FG.brightWhite} LLMon${RESET} ${summary}${tabBar}  ${DIM}(${state.intervalMs / 1000}s)${RESET}`,
    `${FG.gray}${"─".repeat(Math.max(1, cols))}${RESET}`,
  ];

  if (showStrip) {
    const strip = state.poll.statuses.map((st) => {
      const dot = st.online ? `${FG.green}●${RESET}` : `${FG.gray}○${RESET}`;
      const extra = st.online && st.models.length > 0 ? ` ${FG.cyan}${st.models.length}${RESET}` : "";
      return `${dot} ${st.online ? st.name : `${DIM}${st.name}${RESET}`}${extra}`;
    });
    lines.push(` ${strip.join("  ")}`);
    lines.push("");
  }

  if (state.tab === "models" || compact) {
    if (state.poll.models.length === 0) {
      lines.push(
        state.poll.onlineCount > 0
          ? ` ${FG.green}●${RESET} ${DIM}Servers online, no models loaded in memory.${RESET}`
          : ` ${DIM}No local LLM server running. Press [2] to configure endpoints.${RESET}`
      );
    } else {
      const maxRows = Math.max(1, rows - lines.length - 3);
      const start = Math.max(0, Math.min(state.selectedModelIdx - Math.floor(maxRows / 2), state.poll.models.length - maxRows));
      const slice = state.poll.models.slice(start, start + maxRows);

      for (let i = 0; i < slice.length; i++) {
        const idx = start + i;
        const m = slice[i];
        const sel = idx === state.selectedModelIdx;
        const prefix = sel ? BG.selected : "";
        const bCol = badgeColor(m.kind);
        const memBytes = m.vramBytes ?? m.sizeBytes;
        const memText = formatBytes(memBytes);
        const mCol = sizeColor(memBytes);

        const meta = [];
        if (m.quant) meta.push(m.quant);
        if (m.params) meta.push(m.params);
        const ctx = formatContext(m.contextLength);
        if (ctx) meta.push(ctx);
        const ttl = formatRemaining(m.expiresAt);
        if (ttl) meta.push(ttl);
        if (m.pid) meta.push(`PID ${m.pid}`);

        const badgeStr = `${bCol}[${padRight(m.badge, 3)}]${RESET}${prefix}`;
        const rightStr = `${mCol}${padRight(memText, 6)}${RESET}${prefix}${m.unloadable ? (m.unloadMethod === "process" ? `${FG.yellow}stop${RESET}` : `${DIM}×${RESET}`) : `${DIM}–${RESET}`}`;

        const nameW = Math.max(14, compact ? cols - 20 : Math.min(34, Math.floor(cols * 0.4)));
        const metaW = Math.max(0, cols - nameW - 22);
        const metaStr = !compact && metaW > 6 && meta.length ? ` ${DIM}${truncatePlain(meta.join(" · "), metaW)}${RESET}${prefix}` : "";

        lines.push(
          `${prefix} ${sel ? `${FG.cyan}▸${RESET}${prefix}` : " "} ${badgeStr} ${padRight(truncatePlain(m.displayName, nameW), nameW)}${metaStr}  ${rightStr}${RESET}`
        );
      }
    }
  } else {
    const statusById = new Map(state.poll.statuses.map((s) => [s.endpointId, s]));
    const maxRows = Math.max(1, rows - lines.length - 3);
    const start = Math.max(0, Math.min(state.selectedEpIdx - Math.floor(maxRows / 2), state.config.endpoints.length - maxRows));
    const slice = state.config.endpoints.slice(start, start + maxRows);

    for (let i = 0; i < slice.length; i++) {
      const idx = start + i;
      const ep = slice[i];
      const st = statusById.get(ep.id);
      const testRes = state.testResultById[ep.id];
      const sel = idx === state.selectedEpIdx;
      const prefix = sel ? BG.selected : "";
      const meta = PROVIDER_META[ep.kind] ?? PROVIDER_META.openai;
      const dot = !ep.enabled ? `${FG.gray}○${RESET}` : st?.online ? `${FG.green}●${RESET}` : `${FG.red}●${RESET}`;
      const badge = `${badgeColor(ep.kind)}[${padRight(ep.badge || meta.badge, 3)}]${RESET}${prefix}`;
      const stateText = testRes
        ? testRes.ok
          ? `${FG.green}${testRes.text}${RESET}`
          : `${FG.red}${testRes.text}${RESET}`
        : !ep.enabled
          ? `${DIM}disabled${RESET}`
          : st?.online
            ? `${FG.green}${st.latencyMs}ms · ${st.models.length} loaded${RESET}`
            : `${DIM}offline${RESET}`;

      const tags = [];
      if (ep.token) tags.push("token");
      if (ep.kind === "openai" && ep.allowApiUnload) tags.push("api-unload");
      const tagStr = tags.length ? ` ${DIM}[${tags.join(",")}]${RESET}${prefix}` : "";

      lines.push(
        `${prefix} ${sel ? `${FG.cyan}▸${RESET}${prefix}` : " "} ${dot} ${badge} ${padRight(truncatePlain(ep.name, 18), 18)} ${DIM}${padRight(truncatePlain(ep.url, 26), 26)}${RESET}${prefix}${tagStr}  ${stateText}${RESET}`
      );
    }
  }

  while (lines.length < rows - 3) lines.push("");
  lines.push(`${FG.gray}${"─".repeat(Math.max(1, cols))}${RESET}`);

  if (state.prompt) {
    if (state.prompt.kind === "confirm") {
      lines.push(` ${FG.yellow}${state.prompt.message}${RESET} ${BOLD}[y/N]${RESET}`);
    } else {
      const displayVal = state.prompt.masked ? "*".repeat(state.prompt.value.length) : state.prompt.value;
      lines.push(` ${FG.cyan}${state.prompt.label}:${RESET} ${displayVal}${BOLD}_${RESET}  ${DIM}(Enter confirm · Esc cancel)${RESET}`);
    }
  } else if (state.statusMsg) {
    const col = state.statusMsg.level === "error" ? FG.red : state.statusMsg.level === "success" ? FG.green : FG.cyan;
    lines.push(` ${col}${truncatePlain(state.statusMsg.text, cols - 2)}${RESET}`);
  } else {
    lines.push("");
  }

  const help =
    state.tab === "models"
      ? "[↑↓] nav · [u] unload · [U] all · [r] ref · [i] int · [space] pause · [1/2] · [q]"
      : "[↑↓] nav · [space] on/off · [t] test · [a] add · [E] edit · [d] del · [R] · [q]";
  lines.push(` ${DIM}${truncatePlain(help, cols - 2)}${RESET}`);
  return lines;
}

if (UNLOAD_ALL) {
  await refresh();
  const targets = state.poll.models.filter((m) => m.unloadable);
  if (!targets.length) {
    console.log("No unloadable models currently loaded.");
    process.exit(0);
  }
  await performUnloadAll();
  console.log(state.statusMsg?.text ?? "Done.");
  process.exit(state.statusMsg?.level === "error" ? 1 : 0);
}

if (ONCE) {
  await refresh();
  if (JSON_OUT) {
    console.log(JSON.stringify({ config: state.config, poll: state.poll }, null, 2));
  } else {
    const cols = process.stdout.columns || Number(process.env.COLUMNS) || 86;
    const rows = process.stdout.rows || Number(process.env.LINES) || 26;
    console.log(buildLines(cols, rows).slice(0, rows).map((l) => truncateAnsi(l, cols)).join("\n"));
  }
  process.exit(0);
}

let timer = null;
let lastFetchAt = 0;

function render() {
  const cols = process.stdout.columns || 86;
  const rows = process.stdout.rows || 28;
  drawScreen(buildLines(cols, rows), rows, cols);
}

function cleanupAndExit(code = 0) {
  if (timer) clearInterval(timer);
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
  } catch {}
  leaveAltScreen();
  process.exit(code);
}

function startEndpointWizard(existing = null) {
  const draft = existing
    ? { ...existing }
    : {
        id: null,
        kind: "openai",
        name: "Custom LLM",
        url: PROVIDER_META.openai.defaultUrl,
        token: "",
        allowApiUnload: false,
        enabled: true,
        builtin: false,
      };

  const askAllowApi = () => {
    if (draft.kind !== "openai") return finishWizard();
    state.prompt = {
      kind: "confirm",
      message: "Allow POST /models/unload for this OpenAI endpoint?",
      onConfirm: async (yes) => {
        draft.allowApiUnload = yes;
        await finishWizard();
      },
    };
    render();
  };

  const askToken = () => {
    state.prompt = {
      kind: "input",
      label: "Bearer Token (optional, Enter to keep/skip)",
      value: draft.token || "",
      masked: true,
      onSubmit: async (val) => {
        draft.token = val.trim();
        askAllowApi();
      },
    };
    render();
  };

  const askUrl = () => {
    state.prompt = {
      kind: "input",
      label: "Base URL",
      value: draft.url,
      onSubmit: async (val) => {
        try {
          draft.url = normalizeEndpointUrl(val);
        } catch (err) {
          setStatus("error", String(err?.message ?? err));
          state.prompt = null;
          render();
          return;
        }
        askToken();
      },
    };
    render();
  };

  const askName = () => {
    state.prompt = {
      kind: "input",
      label: "Display Name",
      value: draft.name,
      onSubmit: async (val) => {
        draft.name = val.trim() || PROVIDER_META[draft.kind].label;
        askUrl();
      },
    };
    render();
  };

  const finishWizard = async () => {
    state.prompt = null;
    const next = state.config.endpoints.slice();
    if (existing) {
      const idx = next.findIndex((e) => e.id === existing.id);
      if (idx !== -1) next[idx] = { ...next[idx], ...draft };
    } else {
      next.push({
        ...draft,
        id: makeCustomEndpointId(draft.name, next),
      });
    }
    state.config = await saveConfig({ version: 1, endpoints: next });
    await refresh();
    setStatus("success", `Saved endpoint "${draft.name}"`);
    render();
  };

  if (existing) {
    askName();
    return;
  }

  state.prompt = {
    kind: "input",
    label: `Provider kind (${PROVIDER_KINDS.join("/")})`,
    value: draft.kind,
    onSubmit: async (val) => {
      const k = val.trim().toLowerCase();
      draft.kind = PROVIDER_KINDS.includes(k) ? k : "openai";
      draft.url = PROVIDER_META[draft.kind].defaultUrl;
      draft.name = PROVIDER_META[draft.kind].label;
      askName();
    },
  };
  render();
}

process.on("SIGINT", () => cleanupAndExit(0));
process.on("SIGTERM", () => cleanupAndExit(0));
process.on("SIGWINCH", render);

enterAltScreen();
render();

if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", async (chunk) => {
    if (chunk === "\x03") cleanupAndExit(0);

    if (state.prompt) {
      if (state.prompt.kind === "confirm") {
        const cb = state.prompt.onConfirm;
        state.prompt = null;
        const yes = chunk.toLowerCase() === "y";
        if (!yes && state.prompt === null) setStatus("info", "Cancelled");
        if (cb) await cb(yes);
        render();
        return;
      }

      if (chunk === "\x1b") {
        state.prompt = null;
        setStatus("info", "Cancelled");
        render();
      } else if (chunk === "\r" || chunk === "\n") {
        const val = state.prompt.value;
        const cb = state.prompt.onSubmit;
        state.prompt = null;
        await cb(val);
        render();
      } else if (chunk === "\x7f" || chunk === "\b") {
        state.prompt.value = state.prompt.value.slice(0, -1);
        render();
      } else if (chunk >= " " && chunk !== "\x7f") {
        state.prompt.value += chunk;
        render();
      }
      return;
    }

    const low = chunk.toLowerCase();
    if (chunk === "\x1b" || low === "q") {
      cleanupAndExit(0);
    } else if (chunk === "\t") {
      state.tab = state.tab === "models" ? "endpoints" : "models";
      render();
    } else if (chunk === "1") {
      state.tab = "models";
      render();
    } else if (chunk === "2") {
      state.tab = "endpoints";
      render();
    } else if (chunk === "\x1b[A" || low === "k") {
      if (state.tab === "models" && state.poll.models.length) {
        state.selectedModelIdx = Math.max(0, state.selectedModelIdx - 1);
      } else if (state.tab === "endpoints" && state.config.endpoints.length) {
        state.selectedEpIdx = Math.max(0, state.selectedEpIdx - 1);
      }
      render();
    } else if (chunk === "\x1b[B" || low === "j") {
      if (state.tab === "models" && state.poll.models.length) {
        state.selectedModelIdx = Math.min(state.poll.models.length - 1, state.selectedModelIdx + 1);
      } else if (state.tab === "endpoints" && state.config.endpoints.length) {
        state.selectedEpIdx = Math.min(state.config.endpoints.length - 1, state.selectedEpIdx + 1);
      }
      render();
    } else if (low === "r" && chunk !== "R") {
      lastFetchAt = Date.now();
      await refresh();
      setStatus("info", "Refreshed");
      render();
    } else if (low === "i") {
      state.intervalMs = state.intervalMs === 3000 ? 10000 : 3000;
      render();
    } else if (chunk === " " && state.tab === "models") {
      state.paused = !state.paused;
      render();
      if (!state.paused) {
        lastFetchAt = Date.now();
        await refresh();
        render();
      }
    } else if (state.tab === "models") {
      const model = state.poll.models[state.selectedModelIdx];
      if ((low === "u" || low === "x" || chunk === "\r" || chunk === "\n") && chunk !== "U") {
        if (!model) return;
        if (!model.unloadable) {
          setStatus("error", model.unloadHint || "Unload not supported");
          render();
          return;
        }
        if (model.unloadMethod === "process") {
          state.prompt = {
            kind: "confirm",
            message: `Stop local server process for ${model.displayName} (PID ${model.pid})?`,
            onConfirm: async (yes) => {
              if (yes) await performUnloadOne(model);
            },
          };
          render();
        } else {
          await performUnloadOne(model);
          render();
        }
      } else if (chunk === "U") {
        const targets = state.poll.models.filter((m) => m.unloadable);
        if (!targets.length) return;
        state.prompt = {
          kind: "confirm",
          message: `Unload all ${targets.length} loaded model(s)?`,
          onConfirm: async (yes) => {
            if (yes) await performUnloadAll();
          },
        };
        render();
      }
    } else if (state.tab === "endpoints") {
      const ep = state.config.endpoints[state.selectedEpIdx];
      if ((chunk === " " || low === "e") && chunk !== "E" && ep) {
        const next = state.config.endpoints.map((item) =>
          item.id === ep.id ? { ...item, enabled: !item.enabled } : item
        );
        state.config = await saveConfig({ version: 1, endpoints: next });
        await refresh();
        render();
      } else if (low === "t" && ep) {
        setStatus("info", `Testing ${ep.name}…`);
        render();
        const res = await pollEndpoint(ep, { timeoutMs: 2500 });
        state.testResultById[ep.id] = res.online
          ? { ok: true, text: `${res.latencyMs}ms · ${res.models.length} loaded` }
          : { ok: false, text: res.error || "unreachable" };
        setStatus(res.online ? "success" : "error", `${ep.name}: ${state.testResultById[ep.id].text}`);
        render();
      } else if (low === "a") {
        startEndpointWizard(null);
      } else if (chunk === "E" && ep) {
        startEndpointWizard(ep);
      } else if ((low === "d" || low === "x") && ep) {
        if (ep.builtin) {
          setStatus("error", "Built-in endpoints cannot be deleted (use Space to disable)");
          render();
          return;
        }
        state.prompt = {
          kind: "confirm",
          message: `Delete custom endpoint "${ep.name}"?`,
          onConfirm: async (yes) => {
            if (!yes) return;
            const next = state.config.endpoints.filter((item) => item.id !== ep.id);
            state.config = await saveConfig({ version: 1, endpoints: next });
            await refresh();
            setStatus("info", `Removed "${ep.name}"`);
          },
        };
        render();
      } else if (chunk === "R") {
        state.prompt = {
          kind: "confirm",
          message: "Reset all endpoints to defaults?",
          onConfirm: async (yes) => {
            if (!yes) return;
            state.config = await saveConfig({ version: 1, endpoints: defaultEndpoints() });
            state.testResultById = {};
            await refresh();
            setStatus("info", "Reset endpoints to defaults");
          },
        };
        render();
      }
    }
  });
}

process.stdout.on("resize", () => render());

await refresh();
lastFetchAt = Date.now();
render();

timer = setInterval(async () => {
  if (state.paused || state.busy || state.prompt) return;
  if (Date.now() - lastFetchAt < state.intervalMs) return;
  lastFetchAt = Date.now();
  await refresh();
  render();
}, 500);
