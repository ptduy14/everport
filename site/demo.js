// The interactive VS Code window. It copies the Everport extension and CLI (texts, icons, rules) but never uses the network.
(() => {
  const win = document.getElementById('demo');
  if (!win) return;
  const $ = (sel, root = win) => root.querySelector(sel);
  const $$ = (sel, root = win) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const icon = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  // ---------- state ----------
  const WORKER = 'everport';
  const SUB = 'you';
  const PS = 'PS C:\\dev\\shop-app&gt; ';
  const PORTS = [
    { port: 3000, project: 'web', label: 'node · web', group: 'workspace', http: true },
    { port: 3301, project: 'api', label: 'node · api', group: 'workspace', http: true },
    { port: 8080, project: 'adminer', label: 'adminer (shop-app)', group: 'docker', http: true },
    { port: 5500, label: 'VS Code extension server', group: 'dev', http: true },
    { port: 5432, label: 'postgres.exe', group: 'other', http: false },
  ];
  const GROUPS = [
    ['workspace', 'This workspace', 'folder'],
    ['docker', 'Docker', 'package'],
    ['dev', 'Other dev servers', 'server-process'],
    ['other', 'Other listening ports', 'plug'],
  ];
  const make = (id, label, target) => {
    const name = normalizeName(label);
    return { id, label, name, target, url: `https://${name}-${WORKER}.${SUB}.workers.dev`, enabled: true, busy: '' };
  };
  const s = {
    agent: true, // the background agent: while it is stopped, every switched-on tunnel is offline
    tunnels: [make('b3f1c2', 'web', 'http://127.0.0.1:3000'), make('7ad09e', 'widgets', 'http://127.0.0.1:5500')],
    view: 'everport',
    selected: '',
    files: ['server.ts', 'index.html'],
    tab: 'server.ts',
    panel: 'terminal',
    term: [],
    out: [],
    trusted: new Set(),
    copied: '',
  };

  // The same rules as normalizeTunnelName, normalizeTarget and shortTarget in packages/core.
  function normalizeName(label, random = () => Math.random().toString(16).slice(2, 6)) {
    const max = 62 - WORKER.length;
    const name = label
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max)
      .replace(/-+$/g, '');
    if (!name) return `t-${random()}`;
    return name === WORKER ? `${name}-${random()}` : name;
  }
  function normalizeTarget(input) {
    const raw = input.trim();
    const bad = (why) => {
      throw new Error(`Invalid target "${input}": ${why}`);
    };
    const validPort = (n) => Number.isInteger(n) && n >= 1 && n <= 65535;
    if (!raw) bad('empty');
    if (/^\d+$/.test(raw) && !validPort(+raw)) bad('port must be between 1 and 65535');
    if (/^[a-z0-9-]+$/i.test(raw) && !/^\d+$/.test(raw) && raw.toLowerCase() !== 'localhost')
      bad('not a port or an address; use 3000, localhost:3000 or http://host:3000');
    let url;
    try {
      url = new URL(/^\d+$/.test(raw) ? `http://127.0.0.1:${raw}` : /^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    } catch {
      bad('not a valid URL');
    }
    if (!/^https?:$/.test(url.protocol)) bad('only http and https are supported');
    return url.pathname === '/' ? url.origin : url.origin + url.pathname;
  }
  const targetError = (v) => {
    try {
      normalizeTarget(v);
      return '';
    } catch (e) {
      return e.message;
    }
  };
  const portOf = (target) => {
    const u = new URL(target);
    return u.port || (u.protocol === 'https:' ? '443' : '80');
  };
  const isLocal = (target) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(target).hostname);
  const short = (target) => {
    const u = new URL(target);
    return u.protocol === 'http:' && isLocal(target) && u.pathname === '/' ? `localhost:${u.port || '80'}` : target;
  };

  const stateOf = (t) => (!t.enabled ? 'stopped' : s.agent ? 'active' : 'down');
  const byId = (id) => s.tunnels.find((t) => t.id === id);
  const find = (key) => byId(key) || s.tunnels.find((t) => t.label.toLowerCase() === key.toLowerCase());
  const online = () => s.tunnels.filter((t) => stateOf(t) === 'active').length;
  const appOf = (t) => (isLocal(t.target) ? PORTS.find((p) => String(p.port) === portOf(t.target)) : undefined);
  const newId = () => Math.random().toString(16).slice(2, 8).padEnd(6, '0');

  // Everport runs one change at a time (it holds a lock); the next command waits.
  let lock = Promise.resolve();
  const locked = (work) => (lock = lock.then(work, work));

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  function out(text) {
    const d = new Date();
    const at = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
    s.out.push(`<i>${at}</i> <u>[info]</u> ${esc(text)}`);
    if (s.out.length > 100) s.out.shift();
    if (s.panel === 'output') panel();
  }

  // ---------- files ----------
  const FILES = {
    'server.ts': {
      lang: 'TypeScript',
      icon: 'ts',
      text: `<k>import</k> <v>express</v> <k>from</k> <s>'express'</s>
<k>import</k> { <v>orders</v>, <v>verify</v> } <k>from</k> <s>'./orders'</s>

<k>const</k> <p>app</p> <o>=</o> <f>express</f>()

<c>// Registered in Stripe as https://api-everport.you.workers.dev/webhooks/stripe</c>
<p>app</p>.<f>post</f>(<s>'/webhooks/stripe'</s>, <k>async</k> (<v>req</v>, <v>res</v>) <k>=&gt;</k> {
  <k>const</k> <p>event</p> <o>=</o> <f>verify</f>(<v>req</v>)

  <k>if</k> (<p>event</p>.<v>type</v> <o>===</o> <s>'invoice.paid'</s>) {
    <k>await</k> <p>orders</p>.<f>complete</f>(<p>event</p>.<v>data</v>)
  }
  <p>res</p>.<f>sendStatus</f>(<n>200</n>)
})

<p>app</p>.<f>listen</f>(<n>3301</n>)`,
    },
    'index.html': {
      lang: 'HTML',
      icon: 'html',
      text: `&lt;<v>!DOCTYPE</v> <n>html</n>&gt;
&lt;<v>html</v> <n>lang</n>=<s>"en"</s>&gt;
&lt;<v>head</v>&gt;
  &lt;<v>title</v>&gt;Corner Shop&lt;/<v>title</v>&gt;
&lt;/<v>head</v>&gt;
&lt;<v>body</v>&gt;
  &lt;<v>h1</v>&gt;Corner Shop&lt;/<v>h1</v>&gt;
  &lt;<v>p</v>&gt;Coffee beans, roasted this week.&lt;/<v>p</v>&gt;
  &lt;<v>a</v> <n>href</n>=<s>"/auth/google"</s>&gt;Sign in with Google&lt;/<v>a</v>&gt;
&lt;/<v>body</v>&gt;
&lt;/<v>html</v>&gt;`,
    },
    'widget.js': {
      lang: 'JavaScript',
      icon: 'js',
      text: `<k>const</k> <p>root</p> <o>=</o> <p>document</p>.<f>querySelector</f>(<s>'#order-status'</s>)

<p>root</p>.<v>textContent</v> <o>=</o> <s>'Your order is on its way.'</s>`,
    },
  };

  // ---------- rendering ----------
  const act = (name, label, ic, id = '', extra = '') =>
    `<button type="button" class="ib ${ic === 'debug-stop' ? 'red' : ''}" data-do="${name}" data-id="${id}" title="${label}" aria-label="${label}" ${extra}>${icon(ic)}</button>`;

  // One row of the Tunnels view: icon, description and inline actions as in view-model.ts and package.json.
  function rowHtml(t, i) {
    const state = stateOf(t);
    const port = portOf(t.target);
    const copy = act('copy', 'Copy URL', 'copy', t.id);
    const open = act('open', 'Open in Browser', 'globe', t.id);
    const start = act('start', 'Start', 'play', t.id);
    const [ic, desc, acts] = t.busy
      ? ['loading', `:${port} · ${t.busy}`, copy + open]
      : state === 'active'
        ? ['pass-filled', `:${port} → ${t.name}-${WORKER}`, copy + open + act('stop', 'Stop', 'debug-stop', t.id)]
        : state === 'stopped'
          ? ['circle-outline', `:${port} · Stopped`, copy + open + start]
          : ['debug-disconnect', `:${port} · Offline`, start + copy];
    const focusable = s.selected ? t.id === s.selected : i === 0;
    return `<li class="row ${t.id === s.selected ? 'sel' : ''}" role="treeitem" aria-selected="${t.id === s.selected}" data-row="${t.id}" tabindex="${focusable ? 0 : -1}"><span class="st ${ic}">${icon(ic, t.busy ? 'spin' : '')}</span><span class="nm">${esc(t.label)}</span><span class="ds">${esc(desc)}</span><span class="ra">${acts}</span></li>`;
  }

  function side() {
    if (s.view === 'explorer')
      return `<header><h3>Explorer</h3></header><ul class="files"><li class="dir">${icon('chevron-down')}shop-app</li>${Object.entries(
        FILES,
      )
        .map(
          ([f, d]) =>
            `<li><button type="button" data-do="file" data-id="${f}" class="${f === s.tab ? 'sel' : ''}">${icon(d.icon)}${f}</button></li>`,
        )
        .join('')}</ul>`;
    if (s.view === 'extensions')
      return `<header><h3>Extensions</h3></header><p class="sec-h">${icon('chevron-down')}Installed<b>1</b></p><button type="button" class="ext" data-do="file" data-id="Extension: Everport"><svg class="mk" aria-hidden="true"><use href="#mark"/></svg><span><b>Everport</b><small>A public URL for each local port that never changes.</small><small><b>everport-dev</b></small></span></button>`;
    const has = s.tunnels.length > 0;
    return `<header><h3>Everport: Tunnels</h3>${act('add', 'Add Tunnel', 'add')}${
      has
        ? act('upAll', 'Start All', 'run-all') +
          act('downAll', 'Stop All', 'debug-stop', '', online() ? '' : 'disabled')
        : ''
    }${act('more', 'Views and More Actions...', 'ellipsis')}</header>${
      has
        ? `<ul class="tree" role="tree" aria-label="Tunnels">${s.tunnels.map(rowHtml).join('')}</ul>`
        : `<div class="welcome"><p>No tunnels yet. A tunnel gives a local port a public URL that never changes, even after you restart.</p><button type="button" class="vb" data-do="add">Add a Tunnel</button><p>Tunnels keep running when VS Code is closed.</p></div>`
    }`;
  }

  function editor() {
    const ic = (f) => (FILES[f] ? icon(FILES[f].icon) : icon('extensions'));
    $('.tabs').innerHTML = s.files
      .map(
        (f) =>
          `<span class="tab ${f === s.tab ? 'on' : ''}"><button type="button" data-do="file" data-id="${f}">${ic(f)}${f}</button><button type="button" class="ib x" data-do="close" data-id="${f}" title="Close" aria-label="Close ${f}">${icon('close')}</button></span>`,
      )
      .join('');
    const file = FILES[s.tab];
    $('.crumbs').innerHTML = file ? `${icon(file.icon)}${s.tab}` : '';
    $('.crumbs').hidden = !file;
    $('.lang').textContent = file ? file.lang : '';
    $('.doc').innerHTML = file
      ? `<ol class="code">${file.text
          .split('\n')
          .map((l) => `<li>${l || ' '}</li>`)
          .join('')}</ol>`
      : s.tab
        ? `<div class="extp"><svg class="mk" aria-hidden="true"><use href="#mark"/></svg><div><h4>Everport</h4><p>everport-dev</p><p>A public URL for each local port that never changes. Served from your own Cloudflare account.</p><p><a href="https://marketplace.visualstudio.com/items?itemName=everport-dev.everport-vscode">Marketplace</a> <a href="https://github.com/ptduy14/everport">Repository</a></p></div></div>`
        : '';
  }

  function panel() {
    const p = s.panel;
    $$('[data-panel]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.panel === p)));
    $$('[data-for]').forEach((e) => (e.hidden = e.dataset.for !== p));
    $('.lines').innerHTML =
      p === 'terminal'
        ? s.term.join('\n')
        : p === 'output'
          ? s.out.join('\n')
          : p === 'problems'
            ? 'No problems have been detected in the workspace.'
            : 'Please start a debug session to evaluate expressions';
    $('.scroll').className = `scroll ${p === 'terminal' || p === 'output' ? '' : 'plain'}`;
    $('.prompt').hidden = p !== 'terminal' || running;
    $('.scroll').scrollTop = 1e6;
  }

  function foot() {
    const on = s.tunnels.filter((t) => t.enabled);
    const n = online();
    const [ic, text] =
      on.length && !s.agent
        ? ['debug-disconnect', 'Tunnels offline']
        : n
          ? ['broadcast', `${n} online`]
          : ['broadcast', 'Everport'];
    const words = { active: 'Online', stopped: 'Stopped', down: 'Offline' };
    const bar = $('.status');
    bar.innerHTML = icon(ic) + text;
    bar.title = s.tunnels.length
      ? ['Everport', ...s.tunnels.map((t) => `${t.label}: ${words[stateOf(t)]}`)].join('\n')
      : 'Everport: no tunnels yet';
    $('.copied').innerHTML = s.copied ? `${icon('copy')}Copied ${esc(s.copied)}` : '';
  }

  function render() {
    const f = win.contains(document.activeElement) ? document.activeElement : null;
    const d = f?.dataset;
    hideTip();
    $('.side').innerHTML = side();
    $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === s.view)));
    editor();
    panel();
    foot();
    if (!f || f.isConnected) return;
    // Rendering replaces the buttons, so put keyboard focus back where it was.
    const same =
      d.row !== undefined
        ? $(`[data-row="${d.row}"]`)
        : $$(`[data-do="${d.do}"]`).find((b) => (b.dataset.id || '') === (d.id || '')) ||
          (d.id && $$('[data-row]').find((r) => r.dataset.row === d.id));
    same?.focus({ preventScroll: true });
  }

  // ---------- notifications ----------
  /** A VS Code notification. With `busy` it shows a progress bar and stays until closed. */
  function notify(text, buttons = [], busy = false) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${icon('info', 'inf')}<p></p><span class="tb"><button type="button" class="ib" title="Clear Notification" aria-label="Clear Notification">${icon('close')}</button></span>${
      buttons.length
        ? `<footer><span>Source: Everport</span>${buttons.map((b, i) => `<button type="button" class="vb ${i ? 'sec' : ''}">${b[0]}</button>`).join('')}</footer>`
        : ''
    }${busy ? '<i class="prog"></i>' : ''}`;
    const set = (t) => ($('p', el).textContent = t);
    set(text);
    const close = () => el.remove();
    $('.tb button', el).onclick = close;
    $$('footer button', el).forEach((b, i) => {
      b.onclick = () => {
        close();
        buttons[i][1]();
      };
    });
    const box = $('.toasts');
    while (box.children.length > 2) box.firstChild.remove();
    box.append(el);
    if (!busy) {
      let left = 10;
      const tick = setInterval(() => {
        if (!el.isConnected) clearInterval(tick);
        else if (!el.matches(':hover') && --left <= 0) close();
      }, 1000);
    }
    return { close, set };
  }

  /** Runs `work` with a progress notification titled `title`; `step` adds the message after it and a log line. */
  async function progress(title, work) {
    const n = notify(title, [], true);
    const step = (text) => {
      n.set(`${title}: ${text}`);
      out(`  … ${text}`);
    };
    try {
      return await work(step);
    } finally {
      n.close();
    }
  }

  // ---------- commands of the extension ----------
  const waiting = (t) => `Nothing is running on ${short(t.target)} yet: start your app and requests will reach it.`;

  async function withBusy(t, verb, ms, change) {
    t.busy = verb;
    render();
    await locked(async () => {
      await wait(ms);
      change();
    });
    t.busy = '';
    render();
  }

  async function addTunnel(target, label) {
    const first = s.tunnels.length === 0;
    out(`  ${label} → ${target}`);
    const began = Date.now();
    let t;
    await progress(`Adding ${label}…`, (step) =>
      locked(async () => {
        if (first) step('Setting up Everport in your Cloudflare account.');
        await wait(first ? 1200 : 200);
        step('Creating the public URL…');
        await wait(1500);
        t = make(newId(), label, target);
        s.tunnels.push(t);
        s.agent = true;
      }),
    );
    out(`✓ ${label} is live at ${t.url} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
    render();
    const up = appOf(t);
    if (!up) out(`  ${waiting(t)}`);
    const note = first
      ? ` Heads-up: "${SUB}" is your Cloudflare subdomain and may come from your email. It is in every URL you share.`
      : '';
    notify(`${t.label} is live at ${t.url}. ${up ? "This URL won't change." : waiting(t)}${note}`, [
      ['Copy URL', () => cmd.copy(t.id)],
      ['Open', () => cmd.open(t.id)],
    ]);
  }

  const cmd = {
    add: () => {
      out('▶ Add tunnel');
      pickTarget();
    },
    upAll: async () => {
      out('▶ Start all');
      await progress('Starting tunnels…', (step) =>
        locked(async () => {
          await wait(500);
          step('Connecting…');
          await wait(800);
          s.tunnels.forEach((t) => (t.enabled = true));
          s.agent = true;
        }),
      );
      out(`Start all: ${online()} of ${s.tunnels.length} online`);
      render();
    },
    downAll: async () => {
      out('▶ Stop all');
      const was = s.agent;
      await progress('Stopping tunnels…', () =>
        locked(async () => {
          await wait(700);
          s.agent = false;
        }),
      );
      const text = was
        ? 'Tunnels stopped. Your URLs are kept; Start All brings them back.'
        : 'Nothing to stop: no tunnel is running.';
      out(`✓ ${text}`);
      render();
      notify(text);
    },
    start: async (id) => {
      const t = byId(id);
      out(`▶ Start ${t.label}`);
      // With the agent stopped, Start also starts the agent, which brings up every switched-on tunnel.
      await withBusy(t, 'Starting…', s.agent ? 700 : 1300, () => {
        t.enabled = true;
        s.agent = true;
      });
      out(`✓ ${t.label} online`);
      if (!appOf(t)) {
        out(`  ${waiting(t)}`);
        notify(`${t.label} is online. ${waiting(t)}`);
      }
    },
    stop: async (id) => {
      const t = byId(id);
      out(`▶ Stop ${t.label}`);
      await withBusy(t, 'Stopping…', 500, () => (t.enabled = false));
      out(`✓ ${t.label} stopped. Its URL is kept.`);
    },
    copy: async (id) => {
      const t = byId(id);
      if (!t) return;
      await navigator.clipboard?.writeText(t.url).catch(() => {});
      s.copied = t.url;
      foot();
      clearTimeout(cmd.timer);
      cmd.timer = setTimeout(() => {
        s.copied = '';
        foot();
      }, 3000);
    },
    open: (id) => {
      const t = byId(id);
      if (!t) return;
      const host = new URL(t.url).host;
      if (s.trusted.has(host) || s.trusted.has('*')) return browse(t);
      dialog(
        'info',
        'Do you want Code to open the external website?',
        [`${t.url}/`],
        [
          ['Open', () => browse(t)],
          ['Copy', () => navigator.clipboard?.writeText(`${t.url}/`).catch(() => {})],
          ['Configure Trusted Domains', () => trust(t, host)],
          ['Cancel'],
        ],
      );
    },
    health: async (id) => {
      const t = byId(id);
      out(`▶ Check health of ${t.label}`);
      const n = notify(`Checking ${t.label}…`, [], true);
      await wait(900);
      n.close();
      const text =
        stateOf(t) === 'active'
          ? `${t.label} is healthy: its public URL answers.${appOf(t) ? '' : ` ${waiting(t)}`}`
          : `${t.label} is not running, so there is nothing to check.`;
      out(`${stateOf(t) === 'active' ? '✓' : '✗'} ${text}`);
      notify(text);
    },
    remove: (id) => {
      const t = byId(id);
      out(`▶ Remove ${t.label}`);
      dialog(
        'warning',
        `Remove "${t.label}" and its public URL?`,
        [
          `${t.url} stops working right away. Webhooks, OAuth redirects and connectors that use it will fail.`,
          'To pause it and keep the URL, use Stop instead.',
        ],
        [
          [
            'Remove Tunnel',
            async () => {
              await withBusy(t, 'Removing…', 900, () => (s.tunnels = s.tunnels.filter((x) => x !== t)));
              out(`✓ ${t.label} removed. ${new URL(t.url).host} no longer works.`);
            },
          ],
          ['Cancel', () => out('  Cancelled')],
        ],
      );
    },
    doctor: async () => {
      out('▶ Run Doctor');
      await progress('Checking your setup…', () => wait(1100));
      const rows = [
        ['Node.js', '22.12.0'],
        ['Cloudflare', 'logged in'],
        ...(s.tunnels.length ? [['Relay', `Worker "${WORKER}" on ${SUB}.workers.dev`]] : []),
        ...s.tunnels.filter((t) => t.enabled).map((t) => [t.label, t.url]),
        ['Agent', s.agent ? `running (pid 6140), serving ${online()} tunnel(s)` : 'not running (Start All starts it)'],
      ];
      const w = Math.max(...rows.map((r) => r[0].length));
      rows.forEach((r) => out(`  ✓ ${r[0].padEnd(w)}  ${r[1]}`));
      out('Doctor: all good');
      notify('Doctor: everything looks fine.');
    },
    log: () => {
      s.panel = 'output';
      render();
    },
    refresh: () => render(),
    more: (_, el) =>
      menu(el, [
        ['Refresh', cmd.refresh],
        ['Run Doctor', cmd.doctor],
        ['Show Log', cmd.log],
      ]),
    clear: () => {
      s.out = [];
      panel();
    },
    file: (id) => {
      if (!s.files.includes(id)) s.files.push(id);
      s.tab = id;
      render();
    },
    close: (id) => {
      const i = s.files.indexOf(id);
      s.files.splice(i, 1);
      if (s.tab === id) s.tab = s.files[Math.min(i, s.files.length - 1)] || '';
      render();
    },
  };

  // ---------- context menu ----------
  let opener = null;
  const restoreFocus = () => {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  };
  function closeMenu() {
    const m = $('.menu');
    if (!m) return;
    m.remove();
    restoreFocus();
  }
  function menu(at, items) {
    closeMenu();
    hideTip();
    opener = document.activeElement;
    const el = document.createElement('div');
    el.className = 'menu';
    el.setAttribute('role', 'menu');
    el.innerHTML = items.map((i) => (i ? `<button type="button" role="menuitem">${i[0]}</button>` : '<hr>')).join('');
    win.append(el);
    const base = win.getBoundingClientRect();
    const r = at.getBoundingClientRect ? at.getBoundingClientRect() : { left: at.x, bottom: at.y };
    el.style.left = `${Math.max(4, Math.min(r.left - base.left, base.width - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(r.bottom - base.top, base.height - el.offsetHeight - 4))}px`;
    const real = items.filter(Boolean);
    const buttons = $$('button', el);
    buttons.forEach((b, i) => {
      b.onclick = () => {
        closeMenu();
        real[i][1]();
      };
      b.onmouseenter = () => b.focus({ preventScroll: true });
    });
    el.onkeydown = (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length].focus();
    };
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
  }

  /** The right-click menu of a row, by state, as in the extension's package.json. */
  function rowMenu(at, t) {
    select(t.id);
    const state = stateOf(t);
    const copy = ['Copy URL', () => cmd.copy(t.id)];
    const open = ['Open in Browser', () => cmd.open(t.id)];
    if (t.busy) return menu(at, [copy, open]);
    menu(at, [
      copy,
      open,
      null,
      ...(state !== 'active' ? [['Start', () => cmd.start(t.id)]] : []),
      ...(t.enabled ? [['Stop', () => cmd.stop(t.id)]] : []),
      null,
      ...(state === 'active' ? [['Check Health', () => cmd.health(t.id)]] : []),
      ['Show Log', cmd.log],
      null,
      ['Remove…', () => cmd.remove(t.id)],
    ]);
  }
  function select(id) {
    s.selected = id;
    render();
    $(`[data-row="${id}"]`)?.focus({ preventScroll: true });
  }

  // ---------- hover card of a row ----------
  let tipTimer;
  function hideTip() {
    clearTimeout(tipTimer);
    $('.tip')?.remove();
  }
  function showTip(row) {
    const t = byId(row.dataset.row);
    if (!t || $('.menu')) return;
    const word = { active: 'Online', stopped: 'Stopped', down: 'Offline' }[stateOf(t)];
    const el = document.createElement('div');
    el.className = 'tip';
    el.innerHTML = `<p><b>${esc(t.label)}</b> · ${word}<br><code>${esc(short(t.target))}</code> → <a>${esc(new URL(t.url).host)}</a></p>${
      stateOf(t) === 'down'
        ? "<p><b>The background agent isn't running.</b><br>Fix: click Start, or Start All for every tunnel.</p>"
        : ''
    }<p><em>${icon('lock')} Public URL · stays the same until you remove this tunnel</em></p>`;
    win.append(el);
    const base = win.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    el.style.left = `${Math.min(r.left - base.left + 24, base.width - el.offsetWidth - 6)}px`;
    el.style.top = `${r.bottom - base.top + 2}px`;
  }
  win.addEventListener('mouseover', (e) => {
    const row = e.target.closest('[data-row]');
    if (row && row.contains(e.relatedTarget)) return;
    hideTip();
    if (row && matchMedia('(hover: hover)').matches) tipTimer = setTimeout(() => row.isConnected && showTip(row), 600);
  });
  win.addEventListener('mouseleave', hideTip);

  // ---------- Windows dialog and browser ----------
  function dialog(kind, title, lines, buttons) {
    opener = document.activeElement;
    const m = $('.modal');
    m.innerHTML = `<div class="dlg" role="alertdialog" aria-label="${esc(title)}"><header>Visual Studio Code<button type="button" aria-label="Close">${icon('chrome-close')}</button></header><div class="dbody"><span class="dic ${kind}">${kind === 'info' ? 'i' : '!'}</span><div><h4>${esc(title)}</h4>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div></div><footer>${buttons.map((b) => `<button type="button">${b[0]}</button>`).join('')}</footer></div>`;
    m.hidden = false;
    const done = (i) => {
      m.hidden = true;
      restoreFocus();
      buttons[i][1]?.();
    };
    m.cancel = () => done(buttons.length - 1);
    $('header button', m).onclick = m.cancel;
    $$('footer button', m).forEach((b, i) => (b.onclick = () => done(i)));
    $('footer button', m).focus({ preventScroll: true });
  }

  function trust(t, host) {
    const items = [
      { label: `Trust https://${host}`, add: host },
      { label: 'Trust all domains (disables link protection)', add: '*' },
    ];
    quick({
      placeholder: `Configure Trusted Domains`,
      rows: () => items,
      accept: (r) => {
        s.trusted.add(r.add);
        closeQuick();
        browse(t);
      },
    });
  }

  /** What the public URL answers: the app, or the relay's own words when it cannot. */
  function browse(t) {
    const app = appOf(t);
    const [title, body] =
      stateOf(t) !== 'active' || !byId(t.id)
        ? ['', '<pre>tunnel offline</pre>']
        : !app
          ? [
              '',
              `<pre>Everport: this tunnel works, but nothing is running on ${esc(short(t.target))} on the developer's computer. Start the app and try again.</pre>`,
            ]
          : !app.http
            ? ['', '<div class="err"><h4>This page isn’t working</h4><p>HTTP ERROR 502</p></div>']
            : app.port === 3000
              ? [
                  'Corner Shop',
                  '<div class="shop"><h4>Corner Shop</h4><p>Coffee beans, roasted this week.</p><u>Sign in with Google</u></div>',
                ]
              : app.port === 5500
                ? ['Order status', '<div class="shop"><p>Your order is on its way.</p></div>']
                : app.port === 3301
                  ? ['', '<pre>{"service":"api","ok":true}</pre>']
                  : ['Login - Adminer', '<div class="shop"><h4>Login</h4><p>Adminer</p></div>'];
    const host = new URL(t.url).host;
    opener = document.activeElement;
    const b = $('.browser');
    b.innerHTML = `<header><span class="ctab">${icon('globe')}<span>${esc(title || host)}</span></span><button type="button" title="Close" aria-label="Close browser">${icon('chrome-close')}</button></header><div class="addr">${icon('arrow-left')}${icon('arrow-right')}${icon('refresh')}<span>${esc(host)}</span></div><div class="page">${body}</div>`;
    b.hidden = false;
    const x = $('header button', b);
    x.onclick = () => {
      b.hidden = true;
      restoreFocus();
    };
    x.focus({ preventScroll: true });
  }

  // ---------- quick pick and input box ----------
  function closeQuick() {
    $('.pick').hidden = true;
    $('.pick').innerHTML = '';
  }
  /** `rows(text)` makes a list; `check(text)` makes an input box with a message under it. */
  function quick({ title, placeholder, rows, check, value = '', accept, cancel, busy }) {
    const box = $('.pick');
    box.innerHTML = `${title ? `<h4>${title}</h4>` : ''}<div class="qi"><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${title || placeholder}" placeholder="${esc(placeholder)}"><p class="msg" aria-live="polite" hidden></p></div><i class="prog" hidden></i><ul></ul>`;
    box.hidden = false;
    box.cancel = () => {
      closeQuick();
      cancel?.();
      $('[data-do="add"]')?.focus({ preventScroll: true });
    };
    const input = $('input', box);
    input.value = value;
    const list = $('ul', box);
    let items = [];
    let at = 0;
    const draw = () => {
      const v = input.value;
      if (check) {
        const m = check(v);
        const p = $('.msg', box);
        p.hidden = !m;
        p.textContent = m?.text || '';
        $('.qi', box).className = `qi ${m ? (m.info ? 'info' : 'bad') : ''}`;
        return;
      }
      $('.prog', box).hidden = !busy?.();
      if (busy) input.placeholder = placeholderNow();
      items = rows(v.trim());
      at = Math.min(at, items.length - 1);
      list.innerHTML = items
        .map(
          (r, i) =>
            `<li class="${r.line ? 'line' : ''}"><button type="button" tabindex="-1" class="${i === at ? 'on' : ''}">${r.icon ? icon(r.icon) : ''}<span>${mark(r.label, v)}</span><small>${mark(r.desc || '', v)}</small>${r.group ? `<em>${r.group}</em>` : ''}${r.detail ? `<small class="det">${esc(r.detail)}</small>` : ''}</button></li>`,
        )
        .join('');
      $$('button', list).forEach((b, i) => (b.onclick = () => accept(items[i], input.value)));
      $('.on', list)?.scrollIntoView({ block: 'nearest' });
    };
    const placeholderNow = () =>
      busy() ? 'Looking for running services… you can type a port or URL now' : placeholder;
    const mark = (text, v) => {
      const i = v.trim() ? text.toLowerCase().indexOf(v.trim().toLowerCase()) : -1;
      return i < 0
        ? esc(text)
        : `${esc(text.slice(0, i))}<b>${esc(text.slice(i, i + v.trim().length))}</b>${esc(text.slice(i + v.trim().length))}`;
    };
    input.oninput = () => {
      at = 0;
      draw();
    };
    input.onkeydown = (e) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step && items.length) {
        e.preventDefault();
        at = (at + step + items.length) % items.length;
        draw();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (check) {
          const m = check(input.value);
          if (!m || m.info) accept(null, input.value);
        } else if (items[at]) accept(items[at], input.value);
      }
    };
    draw();
    // No scrollIntoView side effects on the page: the window itself stays where it is.
    input.focus({ preventScroll: true });
    return { draw, open: () => input.isConnected };
  }

  function pickTarget() {
    let scanned = false;
    let showAll = false;
    const cancel = () => out('  Cancelled');
    const q = quick({
      title: 'Add Tunnel · 1 of 2 · Local service',
      placeholder: 'Pick a running service, or type a port or URL',
      busy: () => !scanned,
      cancel,
      rows: (v) => {
        const rows = [];
        const list = scanned ? PORTS : [];
        if (v && !targetError(v) && !list.some((p) => String(p.port) === v))
          rows.push({ icon: 'arrow-right', label: normalizeTarget(v), desc: 'Use what you typed', typed: true });
        for (const [group, title, ic] of GROUPS) {
          if (group === 'other' && !showAll) continue;
          const hit = (p) => `${p.port} ${p.label}`.toLowerCase().includes(v.toLowerCase());
          list
            .filter((p) => p.group === group && hit(p))
            .forEach((p, i) => {
              const shared = s.tunnels.find((t) => isLocal(t.target) && portOf(t.target) === String(p.port));
              const notes = [
                shared ? `Already shared as "${shared.label}" · adding it again gives it a second URL` : '',
                p.http ? '' : "Doesn't answer HTTP · a web URL won't work for it",
              ].filter(Boolean);
              rows.push({
                icon: ic,
                label: String(p.port),
                desc: p.label,
                detail: notes.join(' · '),
                group: i ? '' : title,
                line: !i && rows.length > 0,
                app: p,
              });
            });
        }
        const others = list.filter((p) => p.group === 'other').length;
        if (scanned && !showAll && others)
          rows.push({
            icon: 'list-unordered',
            label: `Show all listening ports… (${others} more)`,
            line: rows.length > 0,
            all: true,
          });
        rows.push({ icon: 'edit', label: 'Enter a port or URL…', line: rows.length > 0, manual: true });
        return rows;
      },
      accept: (r, v) => {
        if (r.all) {
          showAll = true;
          q.draw();
          $('.pick input').focus({ preventScroll: true });
        } else if (r.app) pickName(`http://127.0.0.1:${r.app.port}`, suggest(r.app));
        else if (r.typed) pickName(r.label, portOf(r.label));
        else
          quick({
            title: 'Add Tunnel · 1 of 2 · Local service (required)',
            placeholder: '3000, localhost:3000 or http://127.0.0.1:8080/api',
            value: v,
            cancel,
            check: (x) => {
              const bad = targetError(x);
              return bad ? { text: bad } : null;
            },
            accept: (_, x) => pickName(normalizeTarget(x), portOf(normalizeTarget(x))),
          });
      },
    });
    setTimeout(() => {
      scanned = true;
      if (q.open()) q.draw();
    }, 900);
  }

  const taken = (l) => s.tunnels.some((t) => t.label.toLowerCase() === l.toLowerCase());
  const suggest = (p) =>
    (p.project ? [p.project, `${p.project}-${p.port}`] : []).find((l) => !taken(l)) ?? String(p.port);

  function labelError(input, fallback) {
    const label = input.trim() || fallback;
    if (taken(label)) return `"${label}" is already used by another tunnel.`;
    const name = normalizeName(label, () => '');
    const clash = name.endsWith('-') ? undefined : s.tunnels.find((t) => t.name === name);
    return clash ? `"${label}" would get the same address as "${clash.label}". Pick another name.` : '';
  }

  function pickName(target, fallback) {
    quick({
      title: 'Add Tunnel · 2 of 2 · Name',
      placeholder: `${fallback} (press Enter to use it)`,
      cancel: () => out('  Cancelled'),
      check: (v) => {
        const bad = labelError(v, fallback);
        if (bad) return { text: bad };
        const name = normalizeName(v.trim() || fallback, () => 'xxxx');
        return { info: true, text: `Public URL: https://${name}-${WORKER}.${SUB}.workers.dev` };
      },
      accept: (_, v) => {
        closeQuick();
        $('[data-do="add"]')?.focus({ preventScroll: true });
        addTunnel(target, v.trim() || fallback);
      },
    });
  }

  // ---------- terminal: the everport CLI ----------
  const HELP = `Usage: everport [options] [command]

Stable public URLs for your local services, through a relay in your own
Cloudflare account

Options:
  -v, --version                 output the version number
  -h, --help                    display help for command

Commands:
  login                         Log in to Cloudflare in your browser (runs
                                wrangler login; Everport never sees your
                                credentials)
  add [options] <target>        Add a tunnel to a local service (3000,
                                localhost:3000 or a full URL)
  up [options]                  Start the agent and bring every enabled tunnel
                                up (brings back a lost preview at the same
                                address)
  down                          Stop the agent (your tunnels keep their
                                addresses)
  ls|status [options]           List tunnels and their state
  start <tunnel>                Turn a tunnel on; <tunnel> is an id or label
  stop <tunnel>                 Turn a tunnel off (keeps it and its address);
                                <tunnel> is an id or label
  rm|remove [options] <tunnel>  Remove a tunnel and its preview on Cloudflare;
                                <tunnel> is an id or label
  copy <tunnel>                 Copy a tunnel's URL to the clipboard; <tunnel>
                                is an id or label
  doctor [options]              Check the setup and explain how to fix problems
  help [command]                display help for command`;

  const say = (html) => {
    s.term.push(html);
    if (s.term.length > 120) s.term.shift();
    if (s.panel === 'terminal') panel();
  };
  const red = (t) => `<b class="r">${esc(t)}</b>`;
  const green = (t) => `<b class="g">${t}</b>`;

  function table(ts, health = false) {
    if (!ts.length) return 'No tunnels yet. Add one with: everport add &lt;port&gt;';
    const word = { active: 'online', stopped: 'stopped', down: 'offline' };
    const head = ['ID', 'LABEL', 'URL', 'TARGET', 'STATE', ...(health ? ['HEALTH'] : [])];
    const rows = ts.map((t) => [
      t.id,
      t.label,
      t.url,
      short(t.target),
      word[stateOf(t)],
      ...(health ? [t.enabled ? 'ok' : '-'] : []),
    ]);
    const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
    const line = (cells, paint = (c) => c) =>
      cells
        .map((c, i) => paint(esc(c.padEnd(w[i])), i))
        .join('  ')
        .trimEnd();
    const notes = health
      ? ts
          .filter((t) => stateOf(t) === 'active' && !appOf(t))
          .map(
            (t) =>
              `\n<i>i ${esc(t.label)}: waiting for your app on ${esc(short(t.target))}; start it to serve requests.</i>`,
          )
      : [];
    return (
      [
        line(head),
        line(w.map((n) => '-'.repeat(n))),
        ...rows.map((r) => line(r, (c, i) => (i === 4 && r[4] === 'online' ? green(c) : c))),
      ].join('\n') + notes.join('')
    );
  }

  let running = false;
  async function shell(raw) {
    const text = raw.trim();
    const [first, ...rest] = text.split(/\s+/);
    say(PS + (text ? `<b class="y">${esc(first)}</b>${esc(raw.trimStart().slice(first.length))}` : ''));
    if (!text) return;
    if (/^(clear|cls)$/i.test(first)) {
      s.term = [];
      return panel();
    }
    if (!/^(everport|ep)$/i.test(first))
      return say(
        red(
          `${first}: The term '${first}' is not recognized as a name of a cmdlet, function, script file, or executable program.\nCheck the spelling of the name, or if a path was included, verify that the path is correct and try again.`,
        ),
      );
    running = true;
    panel();
    try {
      await cli(rest.map((a) => a.replace(/^(["'])(.*)\1$/, '$2')));
    } finally {
      running = false;
      render();
      if (s.panel === 'terminal' && typed) input.focus({ preventScroll: true });
    }
  }

  async function cli(args) {
    const [verb, ...rest] = args;
    const fail = (message, hint) => say(`${red(`Error: ${message}`)}\nFix: ${esc(hint)}`);
    if (!verb || verb === 'help' || verb === '--help' || verb === '-h') return say(esc(HELP));
    if (verb === '-v' || verb === '--version') return say('everport 1.1.3 (wrangler 4.166.0)');
    const at = rest.findIndex((a) => a === '-l' || a === '--label');
    const label = at >= 0 ? rest[at + 1] : undefined;
    const arg = rest.find((a, i) => !a.startsWith('-') && !(at >= 0 && i === at + 1));
    const need = ['start', 'stop', 'rm', 'remove', 'copy'].includes(verb);
    if (!arg && (need || verb === 'add'))
      return say(`error: missing required argument '${verb === 'add' ? 'target' : 'tunnel'}'`);
    const t = need ? find(arg) : undefined;
    if (need && !t)
      return fail(
        `No tunnel with id or label "${arg}"`,
        verb === 'copy' ? 'run "everport ls".' : 'run "everport ls" to see your tunnels.',
      );

    switch (verb) {
      case 'login':
        say('Checking your Cloudflare login (the first run downloads wrangler, which can take a minute)...');
        await wait(900);
        return say('Already logged in to Cloudflare.');
      case 'ls':
      case 'status': {
        const health = rest.includes('--health');
        await wait(health ? 800 : 150);
        return say(table(s.tunnels, health));
      }
      case 'up':
        await locked(async () => {
          await wait(500);
          say('  Starting the agent');
          await wait(600);
          say('  The agent is running');
          s.agent = true;
          if (rest.includes('--all')) s.tunnels.forEach((x) => (x.enabled = true));
        });
        return say(table(s.tunnels));
      case 'down': {
        const was = s.agent;
        await locked(async () => {
          await wait(500);
          s.agent = false;
        });
        return say(
          was
            ? 'Stopped. Your tunnels keep their addresses; run "everport up" to bring them back.'
            : 'Nothing to stop: the Everport agent is not running.',
        );
      }
      case 'start':
      case 'stop':
        await locked(async () => {
          await wait(400);
          t.enabled = verb === 'start';
        });
        say(table([t]));
        if (stateOf(t) === 'down') say('The agent is not running yet. Run "everport up".');
        return;
      case 'rm':
      case 'remove':
        await locked(async () => {
          await wait(900);
          s.tunnels = s.tunnels.filter((x) => x !== t);
        });
        say(`  Removed ${esc(t.label)}`);
        return say('Removed. Its public address no longer works.');
      case 'copy':
        await navigator.clipboard?.writeText(t.url).catch(() => {});
        return say(`${esc(t.url)}\nCopied to the clipboard.`);
      case 'doctor':
        await wait(1000);
        return say(
          [
            ['node', 'v22.12.0'],
            ['wrangler', 'wrangler 4.166.0'],
            ['cloudflare login', 'logged in'],
            ['configuration', `${s.tunnels.length} tunnel(s)`],
            ...(s.tunnels.length
              ? [['relay', `Worker "${WORKER}" on ${SUB}.workers.dev`]]
              : [['relay', 'none yet: the first "everport add" creates it']]),
            ...s.tunnels.filter((x) => x.enabled).map((x) => [`tunnel ${x.label}`, x.url]),
            [
              'agent',
              s.agent ? `running (pid 6140), serving ${online()} tunnel(s)` : 'not running ("everport up" starts it)',
            ],
          ]
            .map((r) => `${green('OK  ')}  ${esc(r[0])}: ${esc(r[1])}`)
            .join('\n'),
        );
      case 'add': {
        const bad = targetError(arg);
        if (bad) return fail(bad, 'use a port (3000) or a URL (http://localhost:3000).');
        const target = normalizeTarget(arg);
        const name = label || portOf(target);
        if (taken(name)) return fail(`A tunnel labelled "${name}" already exists`, 'pick another --label.');
        const isFirst = !s.tunnels.length;
        let made;
        await locked(async () => {
          await wait(200);
          say(`  Creating ${esc(name)}${isFirst ? ' and the relay' : ''} on Cloudflare`);
          await wait(1500);
          made = make(newId(), name, target);
          s.tunnels.push(made);
          s.agent = true;
          say(`  ${esc(name)} is ready`);
        });
        say(esc(made.url));
        return say(table([made]));
      }
      default:
        return say(`error: unknown command '${esc(verb)}'`);
    }
  }

  // PowerShell suggests commands in grey while you type; the right arrow accepts.
  const input = $('.prompt input');
  const ghost = $('.ghost');
  const history = ['everport ls'];
  let back = 0;
  let typed = false;
  const suggestions = () => [
    ...history.slice().reverse(),
    'everport add 3301 --label api',
    'everport ls',
    'everport ls --health',
    'everport up',
    'everport down',
    'everport stop web',
    'everport start web',
    'everport doctor',
    'everport rm widgets',
    'everport help',
  ];
  const suggestion = () =>
    input.value ? suggestions().find((x) => x.startsWith(input.value) && x !== input.value) : '';
  const drawGhost = () => {
    const g = suggestion() || '';
    ghost.innerHTML = g ? `<span>${esc(input.value)}</span>${esc(g.slice(input.value.length))}` : '';
  };
  const setInput = (v) => {
    input.value = v;
    drawGhost();
  };
  $('.prompt').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = input.value;
    typed = true;
    setInput('');
    if (v.trim()) history.push(v.trim());
    back = 0;
    shell(v);
  });
  input.addEventListener('input', drawGhost);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && input.selectionStart === input.value.length && suggestion()) {
      e.preventDefault();
      setInput(suggestion());
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      back = Math.max(0, Math.min(history.length, back + (e.key === 'ArrowUp' ? 1 : -1)));
      setInput(back ? history[history.length - back] : '');
    }
  });
  ghost.addEventListener('click', () => {
    if (suggestion()) setInput(suggestion());
    input.focus({ preventScroll: true });
  });

  // ---------- events ----------
  win.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do],[data-view],[data-panel]');
    if (!e.target.closest('.menu') && !(b && b.dataset.do === 'more')) closeMenu();
    if (!b) {
      const row = e.target.closest('[data-row]');
      if (row) select(row.dataset.row);
      else if (e.target.closest('.scroll') && s.panel === 'terminal' && !String(getSelection()))
        input.focus({ preventScroll: true });
      return;
    }
    if (b.dataset.view) {
      s.view = b.dataset.view;
      return render();
    }
    if (b.dataset.panel) {
      s.panel = b.dataset.panel;
      return render();
    }
    cmd[b.dataset.do]?.(b.dataset.id, b);
  });
  win.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-row]');
    if (!row) return;
    e.preventDefault();
    const mouse = e.clientX || e.clientY;
    const id = row.dataset.row;
    rowMenu(mouse ? { x: e.clientX, y: e.clientY } : row, byId(id));
  });
  win.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('.menu')) closeMenu();
      else if (!$('.modal').hidden) $('.modal').cancel();
      else if (!$('.pick').hidden) $('.pick').cancel();
      else if (!$('.browser').hidden) $('.browser header button').click();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && e.target.dataset?.row) {
      e.preventDefault();
      const i = s.tunnels.findIndex((t) => t.id === e.target.dataset.row) + step;
      if (s.tunnels[i]) select(s.tunnels[i].id);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!win.contains(e.target)) closeMenu();
  });

  // ---------- "how it works" steps ----------
  const how = document.getElementById('flow');
  how?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg]');
    if (!b) return;
    const next = how.dataset.on === b.dataset.seg ? '' : b.dataset.seg;
    how.dataset.on = next;
    how.querySelectorAll('[data-seg]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.seg === next)));
  });

  s.term.push(`${PS}<b class="y">everport</b> ls`, table(s.tunnels));
  render();
})();
