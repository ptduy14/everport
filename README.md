<div align="center">

<h1 align="center">
  <img src="https://raw.githubusercontent.com/ptduy14/everport/main/docs/everport-logo.png" alt="Everport" width="360">
</h1>

**A public URL for each local port that never changes.**<br>
Served from your own Cloudflare account. Managed from the CLI or VS Code.

[![ci](https://github.com/ptduy14/everport/actions/workflows/ci.yml/badge.svg)](https://github.com/ptduy14/everport/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![npm](https://img.shields.io/npm/v/everport.svg)](https://www.npmjs.com/package/everport)
[![VS Code Marketplace](https://vsmarketplacebadges.dev/version-short/everport-dev.everport-vscode.svg)](https://marketplace.visualstudio.com/items?itemName=everport-dev.everport-vscode)
[![Open VSX](https://img.shields.io/open-vsx/v/everport-dev/everport-vscode.svg)](https://open-vsx.org/extension/everport-dev/everport-vscode)

[Website](https://everport.pages.dev) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Install](#install) · [Use](#use) · [Good to know](#good-to-know) · [Reference](docs/reference.md)

</div>

---

![Demo in VS Code: Add a Tunnel, pick the Live Server port 5500, name it "demo", and open the public URL, which serves the local page.](docs/everport-demo.gif)

Try it without installing: the [website](https://everport.pages.dev) has a VS Code window you can click through.

Webhook senders, OAuth providers and AI connectors store the URL you give them. When your tunnel gets a new address on every run, you re-register it everywhere, by hand, every time.

Everport gives each local service its own address that **stays the same**, even after you restart your computer. Register it once with Stripe, GitHub, Google or an AI connector and never paste a new one. There is no Everport server: the relay is a small Worker in **your** Cloudflare account.

<!-- TODO(media): terminal recording of the quick start (login, add, open the URL) -->

## Quick start

You need a [Cloudflare account](https://dash.cloudflare.com/sign-up) (the free plan is enough) and Node.js 22.12 or newer.

```bash
npm install -g everport
everport login            # opens your browser; Cloudflare's own tool handles the login
everport add 3000         # the first run creates the relay, then prints the public URL
```

Open the printed address: it serves whatever runs on `http://127.0.0.1:3000`.

## Why Everport

- **A fixed address for each service.** Several at once, free, no domain needed.
- **No warning page** in front of your content. In our tests, scripts and iframes loaded from other sites as normal.
- **Keeps running when you close the terminal or VS Code.** A small background agent holds the tunnels up.
- **Your Cloudflare account, your quota.** No Everport server sits in the middle.
- **A CLI and a VS Code extension** with the same actions.

How it compares with ngrok, Cloudflare Quick Tunnel, zrok and Tailscale Funnel, and where each statement comes from: [docs/comparison.md](docs/comparison.md).

## How it works

![A public request reaches a Worker preview and a Durable Object in your Cloudflare account, then travels down a WebSocket that the Everport agent opened from your computer beforehand, and the agent calls your local service. The public URL stays the same after a restart.](docs/everport-flow.svg)

1. A caller (a webhook, a browser, an AI connector) requests your public address.
2. The relay Worker in your Cloudflare account, through a preview of it made for this tunnel, passes the request to a Durable Object.
3. The Everport agent on your computer has already opened a WebSocket to that Durable Object, so the request travels down it.
4. The agent calls your local service, and the response goes back the same way.

Your computer only connects **out**: no port is opened and no firewall rule is needed. More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Install

**CLI** (needs Node.js 22.12 or newer):

```bash
npm install -g everport
```

The package has no runtime dependencies. It holds the CLI (`everport`, alias `ep`), the background agent and the relay Worker.

**VS Code extension:** search for "Everport" in the Extensions view (publisher `everport-dev`), or run:

```bash
code --install-extension everport-dev.everport-vscode
```

It needs VS Code 1.90 or newer and Node.js 22.12 or newer on your computer. Get it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=everport-dev.everport-vscode) or [Open VSX](https://open-vsx.org/extension/everport-dev/everport-vscode).

**From source:**

```bash
git clone https://github.com/ptduy14/everport.git
cd everport && npm install
npm run build -w everport && npm pack -w everport     # makes everport-1.0.0.tgz
npm install -g ./everport-1.0.0.tgz
```

## Use

```bash
everport login                 # opens your browser; Everport never sees your credentials
everport add 3000              # a port, host:port, or a full URL; prints the public URL
everport add 5500 --label widgets
everport ls --health           # every tunnel, its state, and what answers at its public address
everport down                  # stop the agent; addresses are kept
everport up                    # start again, same addresses
everport label widgets shop    # rename it; the address stays
everport url shop store        # give it a new address; the old one stops working
everport rm shop               # delete the tunnel and its preview from Cloudflare
```

| Command                   | What it does                                                       |
| ------------------------- | ------------------------------------------------------------------ |
| `login`                   | Logs in to Cloudflare in your browser.                             |
| `add <target>`            | Adds a tunnel to a local service. The first one creates the relay. |
| `up` / `down`             | Starts or stops the background agent and every enabled tunnel.     |
| `ls`                      | Lists tunnels; `--health` asks each address who answers.           |
| `start` / `stop <tunnel>` | Turns one tunnel on or off.                                        |
| `up` / `down <group>`     | Starts or switches off one group of tunnels.                       |
| `group set <group> ...`   | Puts tunnels in a group (also `unset`, `rename`, `rm`).            |
| `label <tunnel> <label>`  | Changes a tunnel's label (alias `rename`). The address stays.      |
| `url <tunnel> [name]`     | Changes a tunnel's address. The old one stops working.             |
| `rm <tunnel> [--local]`   | Removes the tunnel and its preview. The address stops working.     |
| `copy <tunnel>`           | Copies the URL to the clipboard.                                   |
| `doctor`                  | Checks your setup and says how to fix each problem.                |

`ls` shows each tunnel as `online`, `stopped` (you turned it off), `offline` (the background agent is not running), `missing` (gone from Cloudflare; `up` brings it back at the same address) or `error` (with a fix printed under the table). With `--health` it also notes a tunnel whose app is not running.

If Cloudflare cannot be reached (offline, logged out, or the relay Worker was deleted), `everport rm <tunnel> --local` forgets a tunnel on this computer only.

After a reboot, run `everport up` (or click **Start All** in VS Code) to start your tunnels again. Something not working? Start with `everport doctor`.

Options, environment variables, the data folder, CI tokens and troubleshooting are in the [reference](docs/reference.md).

### VS Code

Open the Everport view in the Activity Bar to log in to Cloudflare, add a tunnel from a picker of the ports that are listening, start and stop tunnels, copy and open URLs, check health and run the doctor. The status bar shows how many tunnels are online and which need attention. **Show Log** opens the Everport output channel, with a fix for each error.

Two settings matter: `everport.startOnOpen` starts your enabled tunnels when VS Code opens (off by default, because starting makes your local services public), and `everport.nodePath` points to a Node.js 22.12+ executable. Everport finds Node.js on your `PATH` and in the folders of fnm, nvm and Volta; if yours is elsewhere, run **Everport: Select Node.js**. Both are read from your user settings only, never from a workspace's `.vscode/settings.json`.

## Good to know

- **Built on a Cloudflare open beta.** Tunnels are Cloudflare [Workers Previews](https://developers.cloudflare.com/workers/previews/), and Cloudflare's own `wrangler preview` command is labelled open beta. Cloudflare can change or retire them, and Everport does not control that. If they change, the plan is an explicit move to one Worker per tunnel, aimed at keeping the same hostnames; it is not implemented yet. See [docs/contingency.md](docs/contingency.md), and think twice before registering an Everport URL somewhere you cannot easily edit.
- **Your URLs are public.** Anyone who knows a URL can reach the service behind it, so do not expose a service that has no authentication. The address also contains your Cloudflare `workers.dev` subdomain.
- **Free plan limits.** According to Cloudflare's documentation (check the current numbers): 100,000 requests per day for Workers and for Durable Objects, and 100 previews per Worker. Past a limit, requests fail until 00:00 UTC. See the [limits](docs/reference.md#cloudflare-limits); quota use over long sessions has not been measured.
- **AI connectors.** Everport was designed so that connectors such as ChatGPT can load your widgets and pages from a fixed address. We tested it in ChatGPT: an MCP app loaded its widget bundle from an Everport URL inside ChatGPT's sandboxed iframe (November 2026, one setup).
- **Not supported yet:** WebSockets of your own app (for example hot reload; they are refused and the tunnel keeps working), streaming uploads, request flow control.
- **Privacy.** Everport's own code sends no usage data. Cloudflare's wrangler, which Everport runs, has its own setting for that; see [Privacy and security](docs/reference.md#privacy-and-security).
- **A development tool, not for production.** You are responsible for following Cloudflare's terms. Everport comes with no warranty ([MIT license](LICENSE)).

## Contributing

Bug reports and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). For a security problem, see [SECURITY.md](SECURITY.md) and do not open a public issue. Never paste tokens or the contents of `relay-secret`.

## License

[MIT](LICENSE). Everport is unofficial and is not affiliated with, endorsed by or sponsored by Cloudflare. Cloudflare, Workers and Durable Objects are trademarks of Cloudflare, Inc.
