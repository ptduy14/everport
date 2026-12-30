# Reference

Details for people who already use Everport. To get started, see the [README](../README.md).

## Commands

| Command                               | What it does                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `login`                               | Logs in to Cloudflare in your browser (runs `wrangler login`).                                                                                                     |
| `add <target> [-l, --label] [--copy]` | Adds a tunnel to a local service. The first one also creates the relay.                                                                                            |
| `up [--all] [--json]` / `down`        | Starts or stops the background agent and every enabled tunnel. `up` restores a lost preview. `--all` also turns on stopped tunnels, like **Start All** in VS Code. |
| `ls` (`status`) `[--json] [--health]` | Lists tunnels. `--health` asks each public address who answers.                                                                                                    |
| `start` / `stop <tunnel>`             | Turns one tunnel on or off. `<tunnel>` is its id or label.                                                                                                         |
| `up <group>` / `down <group>`         | Turns one group on and starts it, or switches it off. Other tunnels are left as they are.                                                                          |
| `group set <group> <tunnels...>`      | Puts tunnels in a group, creating it. A tunnel is in one group at most.                                                                                            |
| `group unset <tunnels...>`            | Takes tunnels out of their group.                                                                                                                                  |
| `group rename <group> <new-name>`     | Renames a group.                                                                                                                                                   |
| `group rm <group>`                    | Deletes a group. Its tunnels and addresses stay.                                                                                                                   |
| `rm` (`remove`) `<tunnel> [--local]`  | Removes the tunnel and its preview. The address stops working. `--local`: this computer only.                                                                      |
| `url <tunnel> [new-name]`             | Moves the tunnel to a new address, then removes the old one. If it does not connect, nothing changes. Without a name, you edit the current address in place.       |
| `copy <tunnel>`                       | Copies the URL to the clipboard.                                                                                                                                   |
| `doctor [--json]`                     | Checks Node, wrangler, login, the data folder and the relay, and says how to fix each failure.                                                                     |

`<target>` is a port (`3000`), `host:port`, or a full URL. A bare port means `127.0.0.1`. A label, and a name given to `url`, has at most 20 characters.

Results (URLs, tables, JSON) go to stdout. Progress and errors go to stderr, so `--json` and pipes stay clean. Every problem is followed by a line that starts with `Fix:`. Colours are used only when the output is a terminal; set `NO_COLOR` to turn them off. Exit code `0` is success, `1` an error or a failed tunnel, `2` wrong usage.

## Tunnel states

The CLI (`ls`) and the VS Code view use the same words. `--json` keeps the raw state name.

| CLI       | VS Code | `--json`  | Meaning                                                                                                 |
| --------- | ------- | --------- | ------------------------------------------------------------------------------------------------------- |
| `online`  | Online  | `active`  | The public URL is served by your local service.                                                         |
| `stopped` | Stopped | `stopped` | You turned the tunnel off. Its URL is kept.                                                             |
| `offline` | Offline | `down`    | The background agent is not running, usually after a reboot. `everport up` or **Start** brings it back. |
| `missing` | Missing | `missing` | The URL is gone from Cloudflare. `everport up` or **Start** recreates it at the same address.           |
| `error`   | Error   | `failed`  | The last operation failed. The reason and its fix are shown with it.                                    |

A tunnel stays `online` when your app behind it is not running: the tunnel itself works, and callers get a `502` until you start the app. A health check (`ls --health`, **Check Health**) also tries a plain connection to each online tunnel's local port; if nothing listens, `--json` has `"localDown": true` and `ls --health` prints a note. `doctor` notes it on the tunnel's line without counting it as a problem, and VS Code tells you once, right after **Add Tunnel** or **Start**. A dev server that is still compiling accepts the connection, so it does not count as down.

## Environment variables

| Variable               | Meaning                                                                        |
| ---------------------- | ------------------------------------------------------------------------------ |
| `EVERPORT_DATA_DIR`    | Where Everport keeps its files.                                                |
| `EVERPORT_WORKER_NAME` | Name of the relay Worker (default `everport`); used when the relay is created. |
| `EVERPORT_DEBUG=1`     | Print stack traces for unexpected errors.                                      |
| `NO_COLOR`             | Turn off colours in the CLI output (see [no-color.org](https://no-color.org)). |

## Data folder

By default: `%LOCALAPPDATA%\everport` on Windows, `~/Library/Application Support/everport` on macOS, and `$XDG_DATA_HOME/everport` or `~/.local/share/everport` on Linux. Set `EVERPORT_DATA_DIR` to put it elsewhere.

It holds `tunnels.json` (your tunnels), `relay-secret` (the shared secret between the agent and the relay) and `logs/`. In `logs/`, `agent.log` is the background agent's record of its connections (a dropped connection that comes back is one line; one that stays down is a warning), with a warning when requests cannot reach your app (at most one a minute per tunnel), and a line for how the agent stopped (a stop request, a signal, a kill by Everport, or an unexpected exit), and `everport.log` holds Everport's own notes. Times are local, with the UTC offset. In VS Code, **Show Log** opens the Everport output channel, which prints the path of `agent.log` at the top.

## Cloudflare login and wrangler

Everport talks to Cloudflare through [wrangler](https://developers.cloudflare.com/workers/wrangler/). It uses one pinned version (currently 4.166.0), installed through `npx`. The first command that needs it on a computer downloads wrangler, which takes about a minute; Everport says so while it waits. It then notes where wrangler is (`wrangler-install.json` in the data folder) and starts it directly afterwards, which is faster than going through `npx` every time. If npm installed wrangler without the `workerd` program for your computer (it happens now and then), Everport removes that copy and downloads it again, once.

`everport login` runs `wrangler login`, so the login happens in your browser and Wrangler keeps the credentials. Everport asks wrangler whether you are logged in; it does not read or store the login itself.

**API token instead of a browser login** (for CI): set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. If every call fails with Cloudflare error `9109` or `10000`, check that the token's start date is today or empty.

## Privacy and security

- **Usage data.** Everport's own code makes no analytics or telemetry calls. It talks to your local agent, your local service and your own relay on Cloudflare. Wrangler, which Everport runs, can send anonymous usage data to Cloudflare unless you opt out; see Cloudflare's [system environment variables](https://developers.cloudflare.com/workers/wrangler/system-environment-variables/) (`WRANGLER_SEND_METRICS`). Everport passes your environment to wrangler unchanged, except `WRANGLER_LOG`, which it leaves out: a debug log level makes wrangler print its log where Everport reads answers.
- **Relay secret.** `relay-secret` is written readable only by you (mode `0600`) on macOS and Linux. Windows has no such mode, so the file is protected only by your user folder's permissions.
- **Agent control API.** It listens on `127.0.0.1` only and every call needs a token that is generated each time the agent starts.
- **Public URLs.** Anyone who knows a URL can reach the service behind it.

## The first tunnel takes longer

The first `everport add` also creates the relay Worker in your Cloudflare account. Everport says so while it works. In our measurements from Vietnam on Windows (November 2026, several runs), `add` took 8 to 12 seconds once wrangler was on the computer (it took 22 to 26 seconds before version 1.1.0). The very first time on a computer, downloading wrangler added about 45 to 70 seconds. Your time depends on your network; machines close to Cloudflare are faster. Most of what is left is Cloudflare creating the preview (4 to 6 seconds).

## Agent lifecycle

`everport up` starts one background agent, detached from your terminal and editor, and `everport down` stops it. Closing the terminal or VS Code does not stop it. Nothing starts the agent when your computer boots: run `everport up` again (or turn on `everport.startOnOpen` in VS Code). Tunnel addresses do not change in between.

## VS Code extension

| Setting                | Default | Meaning                                                                                                          |
| ---------------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `everport.startOnOpen` | off     | Start your enabled tunnels when VS Code opens. Off by default because starting makes your local services public. |
| `everport.nodePath`    | empty   | The Node.js (22.12 or newer) Everport runs on. Empty picks one automatically (see below).                        |

Both settings are read from your user settings only. A workspace's `.vscode/settings.json` cannot set them, so opening a repository can neither choose the program Everport runs nor make your services public.

Commands are under the **Everport** category in the Command Palette: Add Tunnel, Start All, Stop All, Start, Stop, Retry, Copy URL, Open in Browser, Check Health, Remove, Run Doctor, Show Log, Refresh, Select Node.js and Log in to Cloudflare.

## Node.js and version managers

Everport needs Node.js **22.12 or newer**. The floor comes from the Cloudflare tool it runs (wrangler 4.166.0 declares `node >=22.12.0`), not from Everport's own code. The CLI always runs on the Node.js that started it. The VS Code extension picks one like this:

1. If `everport.nodePath` is set, it uses exactly that, and says why when it cannot run it.
2. Otherwise it uses `node` from the `PATH` that VS Code has. VS Code started from the Start menu, the Dock or a launcher does not have your shell's `PATH`, so with fnm, nvm or Volta it may find no Node.js, or an older one installed system-wide.
3. If that is missing or older than 22.12, it looks in the folders of fnm, nvm, Volta and asdf (and the usual system places such as Homebrew and `Program Files\nodejs`) and uses the newest version that wrangler runs on. The Everport output channel says which one it picked.

To choose yourself, run **Everport: Select Node.js** from the Command Palette (or press **Choose Node.js** in the Everport view): it lists the versions it found, marks the one in use and where each comes from (fnm, nvm, Volta, asdf or system), and lets you browse for a `node` executable. **Pick automatically** clears the setting and goes back to the steps above. Or set `everport.nodePath` to the result of `node -p process.execPath` run in a terminal where the right Node.js is active.

Everport runs wrangler on the Node.js it picked, whatever the editor's own `PATH` says.

What we checked, on Linux and macOS (GitHub Actions runners) and on Windows: the paths below are what `process.execPath` printed, and the `node` and `wrangler` checks of `everport doctor` passed with each (the Windows row: with the fnm path in the first column).

| Manager | `process.execPath` looks like                                        | Checked on                   |
| ------- | -------------------------------------------------------------------- | ---------------------------- |
| fnm     | `~/.local/share/fnm/node-versions/vX.Y.Z/installation/bin/node`      | Linux, macOS                 |
| fnm     | `%APPDATA%\fnm\node-versions\vX.Y.Z\installation\node.exe`           | Windows                      |
| nvm     | `~/.nvm/versions/node/vX.Y.Z/bin/node`                               | Linux (not checked on macOS) |
| Volta   | `~/.volta/tools/image/node/X.Y.Z/bin/node` (not the `bin/node` shim) | Linux, macOS                 |

On Windows with fnm, `process.execPath` can show a `fnm_multishells\...` folder. That is a link (a junction) to the installed version, with the npm files next to it, but the `node-versions` path is the stable one. We did not check nvm-windows, asdf or other managers.

## Troubleshooting

Start with `everport doctor`: it checks each piece and prints a fix for every failure.

- **"You are not logged in to Cloudflare"**: run `everport login`, or set the API token variables.
- **The URL answers `503 tunnel offline`**: the agent is not running. Run `everport up`.
- **The URL answers `502` "this tunnel works, but nothing is running on localhost:…"**: your app is not running. Start it; nothing is wrong with the tunnel. Another `502` "the app on localhost:… failed to answer" means the app is running but dropped the call.
- **Large files load slowly, or some requests answer `504` "local server did not answer in time" while a page loads**: every response is uploaded from your computer to Cloudflare, so your upload speed to `workers.dev` limits the tunnel. On some networks it is much slower than a speed test suggests: we measured 50 to 100 KB/s to the addresses `workers.dev` uses while uploads to other Cloudflare addresses ran at more than 1 MB/s. Serve built, compressed files rather than a whole project folder, and try another network to compare.
- **A tunnel shows `missing`**: its preview was lost on Cloudflare. `everport up` recreates it at the same address.
- **A tunnel shows a health of `mismatch`**: another Worker answers at that address. Remove the tunnel and add it again.
- **The first command takes a minute**: wrangler is downloaded once through `npx`, then cached.
- **An error says npm installed wrangler "without the workerd program"**: Everport already tried to download it again once. Run `everport doctor`, which tries again; if it keeps failing, check your network or npm proxy settings.
- **VS Code says it needs Node.js 22.12, but your terminal has it**: VS Code did not inherit your shell's `PATH`. See [Node.js and version managers](#nodejs-and-version-managers).
- **An error says Wrangler requires at least Node.js v22.12.0**: the Node.js that runs wrangler is older than that. Switch to a newer Node.js, or set `everport.nodePath`.
- **A tunnel cannot be removed because Cloudflare cannot be reached** (offline, logged out, or the Worker was deleted by hand): `everport rm <tunnel> --local`, or **Remove from List Only** in VS Code, forgets it on this computer. Its preview may stay on Cloudflare; delete it in the Cloudflare dashboard if needed.
- **Tunnels show `offline` after a reboot**: nothing starts the agent when your computer boots. Run `everport up`, or click **Start All** in VS Code.
- **A tunnel shows "Error: opened in another window"**: another VS Code window or the CLI took the tunnel over. **Retry** takes it back to this window, and the other one loses it.

## Cloudflare limits

Taken from Cloudflare's documentation on 22 November 2026. Check the current numbers.

- Workers Free plan: 100,000 requests per day ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
- Durable Objects on the Free plan: SQLite-backed only, 100,000 requests per day, with a 20:1 ratio for incoming WebSocket messages ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)).
- Previews: 100 per Worker on the Free plan; past that Cloudflare deletes the least recently deployed one ([Previews](https://developers.cloudflare.com/workers/previews/)).
- Past a daily limit, operations of that type fail until 00:00 UTC.

We have not measured how much of this quota long sessions use.

## Known behaviour

- Cancelling a request halfway can take about 30 seconds to reach your local service.
- A tunnel's name becomes part of its hostname, so labels are lowercased, cleaned and shortened to fit.
- If something other than your relay answers at a tunnel's address, `up` refuses to touch it and tells you.
- Your app receives `Host: 127.0.0.1:<port>` (or the host of its target). The public host is in `X-Forwarded-Host` and the scheme in `X-Forwarded-Proto` (`https`), so an app that builds absolute links (redirects, OAuth callbacks) should read those. Everport sets `X-Forwarded-Host` itself and ignores one sent by a caller.
- Not supported yet: WebSockets of your own app (for example hot reload), streaming uploads, request flow control.
