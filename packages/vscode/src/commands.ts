import * as vscode from 'vscode';
import {
  NodeLocalProbe,
  NodePortScanner,
  EverportError,
  normalizeTarget,
  scanPorts,
  shortTarget,
  typedUrlName,
  urlFixedText,
  urlInput,
  type PortCandidate,
  type TunnelStatus,
  type EverportErrorCode,
} from '@everport/core';
import type { App } from './app.js';
import {
  pickedTarget,
  pickerEntries,
  pickerPlaceholder,
  sharedNames,
  sharedPorts,
  suggestedLabel,
  type PickEntry,
} from './port-items.js';
import {
  CHANGE_URL_BUTTON,
  DOWN_MESSAGES,
  addedMessage,
  changeUrlDetail,
  changeUrlQuestion,
  startedWaitingMessage,
  waitingForApp,
  defaultLabel,
  doctorReport,
  errorText,
  failedNotice,
  groupNameError,
  healthMessage,
  labelError,
  LOGGED_IN_TEXT,
  PREPARING_TITLE,
  LOGIN_WAIT_TEXT,
  LOGIN_WAIT_TITLE,
  REMOVE_BUTTON,
  REMOVE_LOCAL_BUTTON,
  REMOVE_LOCAL_DETAIL,
  removeDetail,
  removeLocalQuestion,
  removeQuestion,
  targetError,
  urlChangedMessage,
  urlNameError,
  urlPreview,
} from './ui-text.js';
import { STATE_WORDS, membersOf, type GroupNode } from './view-model.js';

/** `start` only brings a tunnel up when the agent runs; otherwise start the agent too, so one click is enough. */
const needsUp = (t: TunnelStatus) => t.state === 'down' || t.state === 'missing';

export function registerCommands(ctx: vscode.ExtensionContext, app: App): void {
  const reg = (id: string, fn: (...args: never[]) => unknown) =>
    ctx.subscriptions.push(vscode.commands.registerCommand(`everport.${id}`, fn));

  reg('refresh', () => {
    app.resetEverport(); // also retries finding Node after the person installed it
    return app.refresh();
  });
  reg('showLog', () => app.showLog());
  reg('selectNode', () => app.selectNode());

  reg('add', () =>
    app.run('Add tunnel', async () => {
      const ep = await app.ep();
      // Asked while the person picks a port and a name. The first time, wrangler is downloaded during this check.
      let preparing = false;
      const off = ep.on('event', (e) => (preparing ||= e.type === 'wrangler:preparing'));
      let settled = false;
      const login = ep
        .isLoggedIn()
        .then(
          (loggedIn) => ({ loggedIn }),
          (error: unknown) => ({ error }),
        )
        .finally(() => {
          settled = true;
          off();
        });

      const picked = await pickTarget(app);
      if (!picked) return app.log('info', '  Cancelled');
      const { target: normalized, fallback } = picked;
      // Starts empty (not prefilled), so it does not look like step 1 again; empty means "use the default".
      const typed = await vscode.window.showInputBox({
        title: 'Add Tunnel · 2 of 2 · Name',
        prompt: `Part of the public URL. Press Enter to keep "${fallback}".`,
        placeHolder: `${fallback} (press Enter to use it)`,
        ignoreFocusOut: true,
        validateInput: (v) => {
          const error = labelError(v, app.statuses, fallback, app.workerName);
          if (error) return error;
          const url = urlPreview(v.trim() || fallback, app.statuses, app.workerName);
          return { message: `Public URL: ${url}`, severity: vscode.InputBoxValidationSeverity.Info };
        },
      });
      if (typed === undefined) return app.log('info', '  Cancelled'); // Esc cancels the whole add
      const checked = settled
        ? await login
        : await vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: preparing ? PREPARING_TITLE : 'Checking your Cloudflare login…',
            },
            () => login,
          );
      if ('error' in checked) throw checked.error;
      if (!checked.loggedIn) throw new EverportError('NOT_LOGGED_IN', 'You are not logged in to Cloudflare', '');
      const label = typed.trim() || fallback;
      const first = app.statuses.length === 0;
      app.log('info', `  ${label} → ${normalized}`);
      const started = Date.now();
      // The first tunnel also creates the relay on Cloudflare, which takes about 20 s.
      await app.progress(`Adding ${label}…`, (e) => e.add({ target: normalized, label }));
      await app.refresh();
      const added = app.statuses.find((t) => t.label === label);
      if (added?.state === 'active') {
        app.log('info', `✓ ${label} is live at ${added.url} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
        const running = await appRunning(added);
        if (!running) app.log('info', `  ${waitingForApp(added)}`);
        const pick = await vscode.window.showInformationMessage(
          addedMessage(added, first, running),
          'Copy URL',
          'Open',
        );
        if (pick === 'Copy URL') await copyUrl(added);
        if (pick === 'Open') await openUrl(added);
      } else if (added?.state === 'failed' && added.error) {
        throw new EverportError(added.error.code as EverportErrorCode, added.error.message, added.error.hint);
      }
    }),
  );

  reg('upAll', () =>
    app.run('Start all', async () => {
      await app.progress('Starting tunnels…', (ep) => ep.up({ all: true }));
      await app.refresh();
      await app.reportStartAll();
    }),
  );

  reg('downAll', () =>
    app.run('Stop all', async () => {
      const outcome = await app.progress('Stopping tunnels…', (ep) => ep.down());
      await app.refresh();
      if (outcome === 'killed') app.log('info', '  The agent did not stop in time and was ended by force');
      app.log('info', `✓ ${DOWN_MESSAGES[outcome]}`);
      void vscode.window.showInformationMessage(DOWN_MESSAGES[outcome]);
    }),
  );

  reg('start', (t: TunnelStatus) =>
    app.run(`Start ${t.label}`, async () => {
      await app.withBusy([t.id], 'Starting…', async () => {
        const ep = await app.ep();
        // Only this tunnel: starting one must not make the others public.
        if (needsUp(await ep.start(t.id))) await ep.up({ tunnels: [t.id] });
      });
      logTunnelResult(app, t.id);
      // Right after Start is when a 502 would be blamed on Everport: say once if the app is not running.
      const now = app.statuses.find((s) => s.id === t.id);
      if (now?.state === 'active' && !(await appRunning(now))) {
        app.log('info', `  ${waitingForApp(now)}`);
        void vscode.window.showInformationMessage(startedWaitingMessage(now));
      }
    }),
  );

  reg('stop', (t: TunnelStatus) =>
    app.run(`Stop ${t.label}`, async () => {
      await app.withBusy([t.id], 'Stopping…', async () => void (await (await app.ep()).stop(t.id)));
      app.log('info', `✓ ${t.label} stopped. Its URL is kept.`);
    }),
  );

  // Retry checks this tunnel again; the others are left as they are.
  reg('retry', (t: TunnelStatus) =>
    app.run(`Retry ${t.label}`, async () => {
      await app.viewProgress(() =>
        app.withBusy([t.id], 'Retrying…', async () => void (await (await app.ep()).up({ tunnels: [t.id] }))),
      );
      logTunnelResult(app, t.id);
    }),
  );

  registerGroupCommands(reg, app);

  reg('rename', (t: TunnelStatus) =>
    app.run(`Rename ${t.label}`, async () => {
      const others = app.statuses.filter((s) => s.id !== t.id);
      const typed = await vscode.window.showInputBox({
        title: `Rename ${t.label}`,
        prompt: 'URL stays the same.', // short: VS Code adds "(Press 'Enter' to confirm…)" on the same line
        value: t.label,
        ignoreFocusOut: true,
        validateInput: (v) => labelError(v, others),
      });
      const label = typed?.trim();
      if (!label || label === t.label) return app.log('info', '  Cancelled');
      await (await app.ep()).relabel(t.id, label);
      await app.refresh();
      app.log('info', `✓ ${t.label} is now ${label}`);
    }),
  );

  reg('changeUrl', (t: TunnelStatus) =>
    app.run(`Change URL of ${t.label}`, async () => {
      const preview = (name: string) => urlPreview(name, app.statuses, app.workerName);
      const typed = await vscode.window.showInputBox({
        title: `Change URL of ${t.label}`,
        prompt: `Only "${t.name}" can change.`,
        ...urlInput(t),
        ignoreFocusOut: true,
        validateInput: (v) => {
          const name = typedUrlName(v, t);
          if (name === undefined) return urlFixedText(t);
          if (name === t.name) return undefined; // not edited yet: Enter cancels
          const error = urlNameError(name, t, app.statuses, app.workerName);
          if (error) return error;
          // "My CMS" becomes "my-cms": say so when the URL will not be exactly what was typed.
          const url = preview(name);
          if (url === v.trim()) return undefined;
          return { message: `New URL: ${url}`, severity: vscode.InputBoxValidationSeverity.Info };
        },
      });
      const name = typed === undefined ? undefined : typedUrlName(typed, t);
      if (!name || name === t.name) return app.log('info', '  Cancelled');
      const pick = await vscode.window.showWarningMessage(
        changeUrlQuestion(t),
        { modal: true, detail: changeUrlDetail(t, preview(name)) },
        CHANGE_URL_BUTTON,
      );
      if (!pick) return app.log('info', '  Cancelled');

      let oldRemoved = true;
      await app.withBusy([t.id], 'Changing URL…', async () => {
        const change = await app.progress(`Changing the URL of ${t.label}…`, (ep) => ep.changeUrl(t.id, name));
        oldRemoved = change.oldRemoved;
      });
      const now = app.statuses.find((s) => s.id === t.id);
      if (!now) return;
      const text = urlChangedMessage(now, oldRemoved);
      app.log(oldRemoved ? 'info' : 'warn', `✓ ${text}`);
      if ((await vscode.window.showInformationMessage(text, 'Copy URL')) === 'Copy URL') await copyUrl(now);
    }),
  );

  reg('remove', (t: TunnelStatus) =>
    app.run(`Remove ${t.label}`, async () => {
      const pick = await vscode.window.showWarningMessage(
        removeQuestion(t),
        { modal: true, detail: removeDetail(t) },
        REMOVE_BUTTON,
      );
      if (!pick) return app.log('info', '  Cancelled');
      try {
        await app.withBusy([t.id], 'Removing…', async () => (await app.ep()).remove(t.id));
      } catch (e) {
        // Cloudflare could not be asked (offline, logged out, Worker gone): offer to forget the tunnel here only.
        if (!(e instanceof EverportError) || ['TUNNEL_NOT_FOUND', 'LOCKED'].includes(e.code)) throw e;
        const { summary } = errorText({ code: e.code, message: e.message, hint: e.hint });
        app.log('warn', `  Cloudflare step failed: ${summary}`);
        const choice = await vscode.window.showWarningMessage(
          removeLocalQuestion(t, summary),
          { modal: true, detail: REMOVE_LOCAL_DETAIL },
          REMOVE_LOCAL_BUTTON,
        );
        if (!choice) throw e;
        await app.withBusy([t.id], 'Removing…', async () => (await app.ep()).remove(t.id, { localOnly: true }));
        app.log('info', `✓ ${t.label} removed from this computer. Its preview may still be on Cloudflare.`);
        return;
      }
      app.log('info', `✓ ${t.label} removed. ${new URL(t.url).host} no longer works.`);
    }),
  );

  reg('checkHealth', (t: TunnelStatus) =>
    app.run(`Check health of ${t.label}`, async () => {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Checking ${t.label}…` },
        () => app.refresh({ health: true }),
      );
      const now = app.statuses.find((s) => s.id === t.id) ?? t;
      const text = healthMessage(now);
      const good = now.health === 'ok'; // an app that is not running is a note, not a problem of the tunnel
      app.log(good || !now.health ? 'info' : 'warn', `${good ? '✓' : '✗'} ${text}`);
      void (now.health && !good ? vscode.window.showWarningMessage(text) : vscode.window.showInformationMessage(text));
    }),
  );

  reg('copyUrl', (t: TunnelStatus) => copyUrl(t));
  reg('openUrl', (t: TunnelStatus) => openUrl(t));

  reg('login', () =>
    app.run('Log in to Cloudflare', async () => {
      // Cloudflare's own tool does the login in the browser; Everport never sees it.
      const ep = await app.ep();
      const done = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: LOGIN_WAIT_TITLE, cancellable: true },
        async (p, token) => {
          p.report({ message: LOGIN_WAIT_TEXT });
          const stop = new AbortController();
          token.onCancellationRequested(() => stop.abort());
          try {
            await ep.login({ signal: stop.signal });
            return true;
          } catch (e) {
            if (e instanceof EverportError && e.code === 'CANCELLED') return false;
            throw e;
          }
        },
      );
      if (!done) return app.log('info', '  Cancelled');
      app.setLoggedIn(true);
      app.log('info', '✓ Logged in to Cloudflare');
      await app.refresh();
      const pick = await vscode.window.showInformationMessage(LOGGED_IN_TEXT, 'Add a Tunnel');
      if (pick === 'Add a Tunnel') await vscode.commands.executeCommand('everport.add');
    }),
  );

  reg('doctor', () =>
    app.run('Run Doctor', async () => {
      const checks = await app.progress('Checking your setup…', (ep) => ep.doctor());
      const { lines, notice } = doctorReport(checks);
      for (const l of lines) app.log(l.level, l.text);
      const ok = checks.every((c) => c.ok);
      const pick = ok
        ? await vscode.window.showInformationMessage(notice)
        : await vscode.window.showWarningMessage(notice, 'Show Details');
      if (pick === 'Show Details') app.showLog();
    }),
  );
}

function registerGroupCommands(reg: (id: string, fn: (...args: never[]) => unknown) => void, app: App): void {
  const idsOf = (name: string) => membersOf(app.statuses, name).map((t) => t.id);

  /** The tunnels ticked by the person, or undefined when cancelled. */
  const pickTunnels = async (title: string, group?: string): Promise<string[] | undefined> => {
    const picked = await vscode.window.showQuickPick(
      app.statuses.map((t) => ({
        label: t.label,
        description: `${shortTarget(t.target)}${t.group && t.group !== group ? ` · in ${t.group}` : ''}`,
        picked: group !== undefined && t.group === group,
        id: t.id,
      })),
      { title, canPickMany: true, ignoreFocusOut: true, placeHolder: 'Pick the tunnels of this group' },
    );
    return picked?.map((p) => p.id);
  };

  const askName = (title: string, value = '') =>
    vscode.window.showInputBox({
      title,
      value,
      ignoreFocusOut: true,
      validateInput: (v) => groupNameError(v, app.statuses, value),
    });

  reg('newGroup', () =>
    app.run('New group', async () => {
      const name = (await askName('New Group · 1 of 2 · Name'))?.trim();
      if (!name) return app.log('info', '  Cancelled');
      const ids = await pickTunnels('New Group · 2 of 2 · Tunnels');
      if (!ids?.length) return app.log('info', '  Cancelled');
      await (await app.ep()).setGroup(name, ids);
      await app.refresh();
      app.log('info', `✓ Group ${name} created`);
    }),
  );

  reg('groupStart', (g: GroupNode) =>
    app.run(`Start group ${g.name}`, async () => {
      const ids = idsOf(g.name);
      await app.withBusy(ids, 'Starting…', () => app.progress(`Starting ${g.name}…`, (ep) => ep.up({ group: g.name })));
      for (const id of ids) logTunnelResult(app, id);
      const notice = failedNotice(membersOf(app.statuses, g.name));
      if (notice) void vscode.window.showWarningMessage(notice.text);
    }),
  );

  reg('groupStop', (g: GroupNode) =>
    app.run(`Stop group ${g.name}`, async () => {
      await app.withBusy(idsOf(g.name), 'Stopping…', async () => (await app.ep()).stopGroup(g.name));
      app.log('info', `✓ ${g.name} stopped. Its URLs are kept.`);
    }),
  );

  reg('groupEdit', (g: GroupNode) =>
    app.run(`Edit group ${g.name}`, async () => {
      const ids = await pickTunnels(`Tunnels of ${g.name}`, g.name);
      if (!ids) return app.log('info', '  Cancelled');
      const ep = await app.ep();
      const left = idsOf(g.name).filter((id) => !ids.includes(id));
      if (ids.length) await ep.setGroup(g.name, ids);
      if (left.length) await ep.setGroup(null, left);
      await app.refresh();
      app.log('info', `✓ Group ${g.name} updated`);
    }),
  );

  reg('groupRename', (g: GroupNode) =>
    app.run(`Rename group ${g.name}`, async () => {
      const name = (await askName('Rename Group', g.name))?.trim();
      if (!name || name === g.name) return app.log('info', '  Cancelled');
      await (await app.ep()).renameGroup(g.name, name);
      await app.refresh();
      app.log('info', `✓ ${g.name} is now ${name}`);
    }),
  );

  reg('groupDelete', (g: GroupNode) =>
    app.run(`Delete group ${g.name}`, async () => {
      await (await app.ep()).removeGroup(g.name);
      await app.refresh();
      app.log('info', `✓ Group ${g.name} deleted. Its tunnels are kept.`);
    }),
  );
}

/** "✓ api online", or the reason it is not. */
function logTunnelResult(app: App, id: string): void {
  const t = app.statuses.find((s) => s.id === id);
  if (!t) return;
  if (t.state === 'active') return app.log('info', `✓ ${t.label} online`);
  if (t.state === 'failed' && t.error) {
    const { summary, fix } = errorText(t.error);
    app.log('error', `✗ ${t.label}: ${summary}`);
    if (fix) app.log('error', `    Fix: ${fix}`);
    return;
  }
  app.log('warn', `${t.label}: ${STATE_WORDS[t.state]}`);
}

/** One TCP connect to the tunnel's local port: does something listen there? */
const appRunning = (t: TunnelStatus): Promise<boolean> => new NodeLocalProbe().listening(t.target).catch(() => true);

async function copyUrl(t: TunnelStatus): Promise<void> {
  await vscode.env.clipboard.writeText(t.url);
  vscode.window.setStatusBarMessage(`$(copy) Copied ${t.url}`, 3000);
}

async function openUrl(t: TunnelStatus): Promise<void> {
  await vscode.env.openExternal(vscode.Uri.parse(t.url));
}

type PickItem = vscode.QuickPickItem & { entry: PickEntry };

/**
 * Step 1 of Add: running services fill in while the scan runs (about 1 s on Windows); typing works at once.
 * Resolves to the target URL and a default label, or undefined when cancelled.
 */
function pickTarget(app: App): Promise<{ target: string; fallback: string } | undefined> {
  const qp = vscode.window.createQuickPick<PickItem>();
  qp.title = 'Add Tunnel · 1 of 2 · Local service';
  qp.matchOnDescription = true;
  qp.ignoreFocusOut = true;
  const state = {
    candidates: null as PortCandidate[] | null,
    showAll: false,
    typed: '',
    sharedNames: sharedNames(app.statuses),
  };
  let closed = false;
  const render = () => {
    if (closed) return; // the scan can finish after the picker is gone
    qp.busy = state.candidates === null;
    qp.placeholder = pickerPlaceholder(state.candidates);
    qp.items = pickerEntries(state).map((entry) =>
      entry.kind === 'separator'
        ? { label: entry.label, kind: vscode.QuickPickItemKind.Separator, entry }
        : {
            label: entry.label,
            ...('description' in entry ? { description: entry.description } : {}),
            ...('detail' in entry && entry.detail ? { detail: entry.detail } : {}),
            alwaysShow: entry.kind !== 'candidate',
            entry,
          },
    );
  };
  render();

  const folders = (vscode.workspace.workspaceFolders ?? [])
    .filter((f) => f.uri.scheme === 'file')
    .map((f) => f.uri.fsPath);
  void scanPorts(new NodePortScanner(), { workspaceFolders: folders, sharedPorts: sharedPorts(app.statuses) })
    .catch((e: unknown) => {
      app.out.warn(`Could not list the running services: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    })
    .then((candidates) => {
      state.candidates = candidates;
      render();
    });

  return new Promise((resolve) => {
    let done = false;
    const finish = (v: { target: string; fallback: string } | undefined) => {
      done = true;
      resolve(v);
      qp.hide();
    };
    qp.onDidChangeValue((v) => {
      state.typed = v;
      render();
    });
    qp.onDidAccept(async () => {
      const entry = qp.selectedItems[0]?.entry ?? qp.activeItems[0]?.entry;
      if (!entry) return;
      if (entry.kind === 'showAll') {
        state.showAll = true;
        render();
      } else if (entry.kind === 'candidate') {
        finish({ target: pickedTarget(entry.candidate), fallback: suggestedLabel(entry.candidate, app.statuses) });
      } else if (entry.kind === 'typed') {
        finish({ target: entry.target, fallback: defaultLabel(entry.target) });
      } else if (entry.kind === 'manual') {
        done = true;
        qp.hide();
        resolve(await askTarget(qp.value));
      }
    });
    qp.onDidHide(() => {
      closed = true;
      qp.dispose();
      if (!done) resolve(undefined);
    });
    qp.show();
  });
}

async function askTarget(value: string): Promise<{ target: string; fallback: string } | undefined> {
  const target = await vscode.window.showInputBox({
    title: 'Add Tunnel · 1 of 2 · Local service (required)',
    prompt: 'Port or URL of the service to share',
    placeHolder: '3000, localhost:3000 or http://127.0.0.1:8080/api',
    value,
    ignoreFocusOut: true,
    validateInput: targetError,
  });
  if (!target) return undefined;
  const normalized = normalizeTarget(target);
  return { target: normalized, fallback: defaultLabel(normalized) };
}
