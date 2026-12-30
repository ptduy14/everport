# Changelog

## 1.1.3

- Fixed: on a slow tunnel, a large file (a JavaScript bundle, for example) could fail to load, with "other side closed" in the log. The local app closed its connection while Everport was still reading the end of the file. Everport now asks for a connection that ends with the answer.
- Fixed: Everport left a `.wrangler` folder, which holds your Cloudflare account ID and name, in the folder you ran it from. That cache now stays in Everport's data folder. Folders left by earlier versions are not removed; you can delete them from projects that do not use wrangler themselves.

Thanks to @ThoNguyenIT for reporting and fixing both.

## 1.1.2

- **Add Tunnel** now warns while you type when a name would get the same address as an existing tunnel (for example "My App" and "my-app"), instead of failing after you confirm.
- Headers that a request or response marks as hop-by-hop in its `Connection` header, and `Proxy-Connection`, are no longer passed between your app and the tunnel.

## 1.1.1

- Fixed: on a slow upload, a tunnel serving large files (a JavaScript bundle, for example) kept reconnecting about every 30 seconds, and the requests in flight failed with `502 agent replaced`. The agent took a late answer to its keep-alive check for a lost connection. It now waits while the response is still being sent, and only reconnects once the connection has really stopped moving.
- Short requests no longer wait in Everport behind a large download on the same tunnel, so they are less likely to end in `504`.

## 1.1.0

- Adding a tunnel is about twice as fast: about 10 seconds instead of more than 20 in our tests. Everport now starts Cloudflare's wrangler directly instead of through `npx` every time, checks your login while it talks to Cloudflare, and starts the background agent at the same time.
- Fixed: the first tunnel on a new computer often failed with "wrangler failed while checking the login". Downloading wrangler now has its own time limit and its own message ("Preparing Cloudflare's wrangler…").
- Fixed: when npm installed wrangler without the `workerd` program for your computer, every command failed. Everport now downloads it again by itself.
- Fixed: a new tunnel could fail or show an error for a moment right after it was created, while Cloudflare was still spreading its settings.
- In VS Code, **Add Tunnel** opens the port picker right away; the login is checked while you choose.
- A tunnel named like your relay (for example `everport`) is no longer deployed twice.
- Setting `WRANGLER_LOG=debug` no longer makes Everport think you are logged out.

## 1.0.1

- Your local app now receives the tunnel's public host in `X-Forwarded-Host`, so redirects and absolute links can use the public URL.
- Fixed: after a Windows shutdown with Fast Startup, every command could fail with "running but does not answer" until you deleted the agent file by hand. An agent that no longer answers on its control port is now recognised as gone, and Stop never touches an unrelated process.
- The agent log says how the agent stopped.
- Fixed: adding a tunnel failed when your user folder has a space (for example `C:\Users\John Smith`), or the agent did not start when a path has `&` or parentheses.
- Adding a tunnel rejects a bare word as the target and says when a port is out of range.

## 1.0.0

First public release.

- Give each local port a public URL that never changes, served by a relay in your own Cloudflare account.
- Log in to Cloudflare from the sidebar, add tunnels from a picker of listening ports, start and stop them, copy and open their URLs, check health, run the doctor and read the log.
- Tunnels keep running after VS Code closes.
- Clear states (Online, Stopped, Offline, Missing, Error) and a fix for every problem.
- Says when a tunnel is ready but your app is not running yet, and the public URL answers with a 502 that says so.
- Remove a tunnel from the list only when Cloudflare cannot be reached.
- Needs Node.js 22.12 or newer. Everport finds it on your `PATH` and in the folders of fnm, nvm and Volta, and **Everport: Select Node.js** lets you choose another.
- Works with the `everport` command-line tool, which manages the same tunnels.
