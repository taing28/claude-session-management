# Claude Session Manager

A single-window desktop app for running multiple **Claude CLI** sessions across
your projects — no more juggling terminal tabs.

- **Left sidebar:** your projects (manually added or auto-scanned from a root
  folder), the current git branch of each, and any number of named Claude
  sessions per project.
- **Right pane:** the live terminal for the selected session.
- **Sessions stay alive when you switch.** Each PTY runs in the Electron main
  process for the life of the app; the renderer just shows/hides the matching
  xterm.js terminal, so scrollback and the running Claude TUI persist.

## Stack

Electron + electron-vite + React + [xterm.js](https://xtermjs.org) (UI) and
[node-pty](https://github.com/microsoft/node-pty) (real pseudo-terminals).

## Setup

```bash
npm install
npm run rebuild   # rebuild node-pty against Electron's ABI (required once after install)
npm run dev       # launch in dev with hot reload
```

> `node-pty` is a native module and must be compiled for Electron's Node ABI.
> `npm run rebuild` runs `@electron/rebuild`. On macOS this needs the Xcode
> Command Line Tools (`xcode-select --install`).

## Build / package

```bash
npm run build     # bundle main + preload + renderer into ./out
npm start         # run the built app
```

(Packaging into a distributable `.app`/`.dmg` via electron-builder can be added
later — `npm run build` + `npm start` is enough for daily use.)

## How sessions work

Each session spawns your login shell (`$SHELL -il`) in the project's directory,
then auto-runs `claude`. Using an interactive login shell means your `PATH`,
rc files, and shell aliases (e.g. `claude` aliased to a wrapper) resolve exactly
as they do in a normal terminal. When `claude` exits, the shell stays open so you
can re-run it or run other commands.

### Per-project Claude flags

Click the **✎** button on a project to open the flags editor. Whatever you save
there is appended to `claude` for every **new** session started in that project —
e.g. `--model opus -c`, or `-p "summarize this repo"`, `-r`, etc. The flags are
persisted per project and shown under the project name. Quick-insert chips cover
the common ones; value-bearing flags like `-p "…"` are typed by hand. Editing a
project's flags only affects sessions created afterward — existing sessions keep
the command they were started with.

State (projects, scan root, session list) is persisted to the app's userData
directory. PTYs are not persisted across app restarts — on relaunch, sessions
show as idle and re-start (running `claude` fresh) when you select them.
