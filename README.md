# herdr-plugin-llmon

Local LLM model monitor & unload TUI plugin for [Herdr](https://herdr.dev).

Displays loaded models from **Ollama**, **LM Studio**, **LM Studio Bionic** (`127.0.0.1:1235`), **llama.cpp**, **MLX / vLLM / OpenAI-compatible** servers, and custom endpoints inside a Herdr popup or split pane, with individual and batch **Unload** plus live endpoint configuration.

![LLMon](preview.png)

> Looking for the Herdr Desktop (`herdr-app`) sidebar mod? See [`JeongSoonMin/herdr-llmon`](https://github.com/JeongSoonMin/herdr-llmon).

## Prerequisites

- Node.js 20+

## Install

```sh
herdr plugin install JeongSoonMin/herdr-plugin-llmon
```

### Keybinding (`~/.config/herdr/config.toml`)

```toml
[[keys.command]]
key = "prefix+shift+o"
type = "plugin_action"
command = "jeongsoonmin.llmon.open"
description = "LLMon split pane"
```

> Note: `jeongsoonmin.llmon.open` opens LLMon in a right-hand split pane by default (use `jeongsoonmin.llmon.open-popup` for a modal popup). `herdr plugin install` does not automatically register keybindings, so after adding the block above to `~/.config/herdr/config.toml`, run `herdr server reload-config` (or press `prefix+shift+r`), or invoke directly without a keybinding via `herdr plugin action invoke jeongsoonmin.llmon.open`.

## Supported Backends

| Backend | Default URL | Badge | Unload Method |
| --- | --- | --- | --- |
| **Ollama** | `http://127.0.0.1:11434` | `OL` | `POST /api/generate` (`keep_alive: 0`), `/api/embed`, `ollama stop` |
| **LM Studio** | `http://127.0.0.1:1234` | `LM` | `POST /api/v1/models/unload` (`instance_id`), `lms unload` |
| **LM Studio Bionic** | `http://127.0.0.1:1235` | `LMB` | `POST /api/v1/models/unload`, `lms unload --host 127.0.0.1:1235` |
| **llama.cpp** | `http://127.0.0.1:8080` | `LC` | `POST /models/unload` or confirmed local `llama-server` `SIGTERM` |
| **MLX / vLLM / OpenAI** | `http://127.0.0.1:8000` | `OA`/`MLX`/`vLLM` | `POST /models/unload` or confirmed local LLM server `SIGTERM` |

## Keybindings (Inside TUI)

| Tab | Key | Action |
| --- | --- | --- |
| Global | `Tab`, `1`, `2` | Switch `Models` / `Endpoints` tab |
| Models | `↑/↓`, `j/k` | Select model |
| Models | `u`, `x`, `Enter` | Unload selected model (`y/N` confirm for local process stop) |
| Models | `U` | Unload all loaded models (`y/N`) |
| Models | `i` / `Space` / `r` | Toggle interval (`3s`/`10s`) / Pause / Refresh |
| Endpoints | `Space`, `e` | Enable / Disable endpoint |
| Endpoints | `t` | Test connection |
| Endpoints | `a` / `E` / `d` / `R` | Add / Edit / Delete custom / Reset defaults |
| Global | `q`, `Esc` | Close popup/pane |

Endpoint settings are saved at `~/.config/herdr-plugin-llmon/config.json`.

## Standalone Usage

```sh
node bin/llmon.mjs               # interactive TUI
node bin/llmon.mjs --once        # single snapshot
node bin/llmon.mjs --once --json # JSON output
node bin/llmon.mjs --unload-all  # unload all loaded models
```

## License

Licensed under the [MIT License](LICENSE).
