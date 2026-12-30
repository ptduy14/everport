// One tunnel: a WebSocket to the relay, kept alive and reconnected, that turns relay requests into calls
// to a local service. The wire format and the token come from @everport/relay.
import { shortTarget, type Logger } from '@everport/core';
import {
  CHUNK_SIZE,
  FrameType,
  connectToken,
  decodeFrame,
  decodeRequestHead,
  encodeFrame,
  encodeResponseHead,
  filterForOrigin,
  filterFromOrigin,
  splitChunks,
  type RequestHead,
} from '@everport/relay';
import { backoffDelay } from './backoff.js';

export type TunnelState = 'connecting' | 'connected' | 'replaced' | 'stopped';

export interface TunnelConfig {
  /** The slug Cloudflare gave the preview: it is the tunnel name inside the relay and in the token. */
  name: string;
  /** The tunnel's public URL (https://<name>-<worker>.<subdomain>.workers.dev). */
  url: string;
  /** Where requests go, e.g. http://127.0.0.1:3000 */
  target: string;
}

export interface TunnelStatus extends TunnelConfig {
  state: TunnelState;
  /** Epoch ms of the last state change. */
  since: number;
  lastError?: string;
  inFlight: number;
}

export interface Timings {
  pingIntervalMs: number;
  /** How long an idle connection may take to answer a ping. */
  pongTimeoutMs: number;
  /**
   * How long a pong may still take after data last left the socket. On a slow upload the ping waits behind the
   * response bytes already queued, so a late pong then means "busy", not "gone".
   */
  drainGraceMs: number;
  /** The longest a pong may take, however busy the connection is. */
  maxPongWaitMs: number;
  /** Delay before reconnecting after a missing pong. */
  fastReconnectMs: number;
  backoffBaseMs: number;
  backoffMaxMs: number;
}

export const DEFAULT_TIMINGS: Timings = {
  pingIntervalMs: 20_000,
  pongTimeoutMs: 10_000,
  drainGraceMs: 30_000,
  maxPongWaitMs: 120_000,
  fastReconnectMs: 300,
  backoffBaseMs: 1000,
  backoffMaxMs: 15_000,
};

/**
 * When to give up on a ping sent at `pingAt`: `pongTimeoutMs` later on an idle connection, and up to
 * `drainGraceMs` after data last left the socket on a busy one, never later than `maxPongWaitMs`.
 */
export function pongDeadline(pingAt: number, lastProgressAt: number, t: Timings): number {
  const deadline = Math.max(pingAt + t.pongTimeoutMs, lastProgressAt + t.drainGraceMs);
  return Math.min(deadline, pingAt + t.maxPongWaitMs);
}

export interface ConnectionDeps {
  logger: Logger;
  timings?: Partial<Timings>;
  random?: () => number;
  now?: () => number;
  /** Another agent took this tunnel. The connection has stopped and will not reconnect. */
  onReplaced?: () => void;
}

/** Close reason the relay sends to an agent that another agent replaced. */
const REPLACED = 'replaced';
/**
 * Large response chunks wait while this much is queued on the socket. Kept small: on a slow upload every byte queued
 * here delays the pings and the other requests behind it.
 */
export const MAX_BUFFERED_BYTES = 256 * 1024;
/** Frames up to this size (heads, ends, resets, small bodies) never wait, so short requests pass long downloads. */
export const SMALL_FRAME_BYTES = 16 * 1024;

/** Whether a frame waits for the socket's queue to shrink before it is sent. */
export const mustWait = (frameBytes: number, bufferedBytes: number): boolean =>
  frameBytes > SMALL_FRAME_BYTES && bufferedBytes > MAX_BUFFERED_BYTES;

interface ActiveRequest {
  head: RequestHead;
  chunks: Uint8Array[];
  abort: AbortController;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const concat = (chunks: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
};

/** Joins the target (which may carry a path prefix) with the request path and query. */
export function buildTargetUrl(target: string, path: string): string {
  const t = new URL(target);
  return `${t.origin}${t.pathname.replace(/\/$/, '')}${path}`;
}

/** `fetch failed` hides the reason; the cause says it (ECONNREFUSED and so on). */
const describeError = (e: unknown): string => {
  const cause = e instanceof Error ? e.cause : undefined;
  if (cause instanceof Error) return cause.message;
  return e instanceof Error ? e.message : String(e);
};

/** The local call failed because nothing listens there: the app behind the tunnel is not running. */
export const appNotRunning = (e: unknown): boolean => {
  // fetch wraps the socket error in `cause`
  const code = (x: unknown) => (x as { code?: unknown } | undefined)?.code;
  return code(e) === 'ECONNREFUSED' || code(e instanceof Error ? e.cause : undefined) === 'ECONNREFUSED';
};

/** What the caller reads in the 502 body: who failed, and that it is not the tunnel. */
export function localErrorBody(e: unknown, target: string): string {
  return appNotRunning(e)
    ? `Everport: this tunnel works, but nothing is running on ${shortTarget(target)} on the developer's computer. ` +
        'Start the app and try again.\n'
    : `Everport: the app on ${shortTarget(target)} failed to answer: ${describeError(e)}\n`;
}

/** At most one log line per tunnel this often about requests that could not reach the app. */
const LOCAL_FAILURE_LOG_MS = 60_000;

/** Failed reconnects before the log says the tunnel is still offline. */
const OFFLINE_WARN_ATTEMPTS = 3;

export class TunnelConnection {
  private state: TunnelState = 'connecting';
  private since: number;
  private lastError: string | undefined;
  private current: WebSocket | null = null;
  /** Clears the keep-alive timers and requests of the current socket. */
  private teardown: (() => void) | undefined;
  private requests = new Map<number, ActiveRequest>();
  private attempt = 0;
  /** When the last working connection dropped; undefined while connected or before the first one. */
  private droppedAt: number | undefined;
  private dropReason = '';
  /** When the log last said that a request could not reach the app, so a burst of requests logs one line. */
  private localFailureLoggedAt: number | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private token = '';
  private target: string;
  private readonly timings: Timings;
  private readonly random: () => number;
  private readonly now: () => number;
  /** Bytes handed to each socket, to tell how much of it has left for the network. */
  private readonly sentBytes = new WeakMap<WebSocket, number>();

  constructor(
    private readonly config: TunnelConfig,
    private readonly secret: string,
    private readonly deps: ConnectionDeps,
  ) {
    this.timings = { ...DEFAULT_TIMINGS, ...deps.timings };
    this.random = deps.random ?? Math.random;
    this.now = deps.now ?? Date.now;
    this.since = this.now();
    this.target = config.target;
  }

  /** Computes the token and opens the first connection. Resolves without waiting for the connection to open. */
  async start(): Promise<void> {
    this.token = await connectToken(this.secret, this.config.name);
    if (!this.stopped) this.connect();
  }

  setTarget(target: string): void {
    this.target = target;
  }

  status(): TunnelStatus {
    return {
      name: this.config.name,
      url: this.config.url,
      target: this.target,
      state: this.state,
      since: this.since,
      ...(this.lastError !== undefined && { lastError: this.lastError }),
      inFlight: this.requests.size,
    };
  }

  /** Closes the socket, aborts requests in flight and stops reconnecting. */
  stop(): void {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    const ws = this.current;
    this.current = null;
    // The socket's own close handler ignores a socket that is no longer current, so clear its timers here.
    this.teardown?.();
    this.teardown = undefined;
    this.abortAll();
    this.setState('stopped');
    if (ws) {
      try {
        ws.close(1000, 'agent stopping');
      } catch {
        // already closed
      }
    }
  }

  /** The agent runs in the background, so this line is how the person learns why their URL answered 502. */
  private noteLocalFailure(e: unknown): void {
    const now = this.now();
    if (this.localFailureLoggedAt !== undefined && now - this.localFailureLoggedAt < LOCAL_FAILURE_LOG_MS) return;
    this.localFailureLoggedAt = now;
    const where = shortTarget(this.target);
    this.deps.logger.warn(
      appNotRunning(e)
        ? `tunnel ${this.config.name}: a request could not reach ${where} (nothing is running there)`
        : `tunnel ${this.config.name}: the app on ${where} failed to answer: ${describeError(e)}`,
    );
  }

  /** Remembers the first drop of an outage; a socket that never opened is not a drop. */
  private markDropped(reason: string): void {
    if (this.droppedAt !== undefined || this.state !== 'connected') return;
    this.droppedAt = this.now();
    this.dropReason = reason;
  }

  private setState(state: TunnelState, error?: string): void {
    if (error !== undefined) this.lastError = error;
    if (state === this.state) return;
    this.state = state;
    this.since = this.now();
  }

  private abortAll(): void {
    for (const r of this.requests.values()) r.abort.abort();
    this.requests.clear();
  }

  private wsUrl(): string {
    const u = new URL('/__connect', this.config.url);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    u.searchParams.set('token', this.token);
    return u.toString();
  }

  private scheduleReconnect(fast: boolean): void {
    if (this.stopped || this.reconnectTimer) return;
    const delay = fast
      ? this.timings.fastReconnectMs
      : backoffDelay(this.attempt++, this.random, this.timings.backoffBaseMs, this.timings.backoffMaxMs);
    // A drop that heals on the first tries is normal and logged once, when it is back; say so only if it lasts.
    if (this.attempt === OFFLINE_WARN_ATTEMPTS || (this.attempt > 0 && this.attempt % 20 === 0)) {
      const why = this.lastError ? `: ${this.lastError}` : '';
      this.deps.logger.warn(`tunnel ${this.config.name}: still offline after ${this.attempt} tries${why}`);
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (!this.stopped) this.connect();
    }, delay);
  }

  private connect(): void {
    const { logger } = this.deps;
    const name = this.config.name;
    const ws = new WebSocket(this.wsUrl()); // the URL carries the token: never log it
    ws.binaryType = 'arraybuffer';
    this.current = ws;
    const requests = new Map<number, ActiveRequest>();
    this.requests = requests;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let pongTimer: ReturnType<typeof setTimeout> | undefined;
    let pingAt: number | undefined;
    // Data that has left the socket's queue: it only moves while the relay keeps reading, so it shows life.
    let leftQueue = 0;
    let lastProgressAt = 0;
    const noteProgress = () => {
      const left = (this.sentBytes.get(ws) ?? 0) - ws.bufferedAmount;
      if (left > leftQueue) {
        leftQueue = left;
        lastProgressAt = this.now();
      }
    };

    const dropForMissingPong = () => {
      this.markDropped(' (no answer from Cloudflare)');
      this.current = null;
      teardown();
      try {
        ws.close(1000, 'pong timeout');
      } catch {
        // already closed
      }
      this.setState('connecting', 'no pong from the relay');
      this.scheduleReconnect(true);
    };

    const checkPong = () => {
      pongTimer = undefined;
      if (ws !== this.current || pingAt === undefined) return;
      noteProgress();
      const wait = pongDeadline(pingAt, lastProgressAt, this.timings) - this.now();
      if (wait <= 0) return dropForMissingPong();
      pongTimer = setTimeout(checkPong, Math.min(wait, this.timings.pongTimeoutMs));
    };

    const teardown = () => {
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      for (const r of requests.values()) r.abort.abort();
      requests.clear();
    };
    this.teardown = teardown;

    ws.onopen = () => {
      this.attempt = 0;
      this.lastError = undefined;
      this.setState('connected');
      if (this.droppedAt === undefined) {
        logger.info(`tunnel ${name}: connected`);
      } else {
        const secs = ((this.now() - this.droppedAt) / 1000).toFixed(1);
        logger.info(`tunnel ${name}: connection dropped${this.dropReason}, back online after ${secs} s`);
        this.droppedAt = undefined;
      }
      pingTimer = setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        noteProgress();
        ws.send('ping');
        if (pingAt !== undefined) return; // an earlier ping is still waiting: its deadline stays
        pingAt = this.now();
        pongTimer = setTimeout(checkPong, this.timings.pongTimeoutMs);
      }, this.timings.pingIntervalMs);
    };

    ws.onerror = (e) => {
      const message = (e as { message?: string }).message;
      this.lastError = message || 'connection error';
    };

    ws.onclose = (e) => {
      if (ws !== this.current) return; // an older socket: its events no longer matter
      teardown();
      this.current = null;
      if (e.reason === REPLACED) {
        this.setState('replaced', 'another agent took this tunnel');
        logger.warn(`tunnel ${name}: another agent took this tunnel, stopping it here`);
        this.deps.onReplaced?.();
        return;
      }
      this.markDropped(e.code === 1006 ? '' : ` (closed with code ${e.code})`);
      this.setState('connecting', this.lastError ?? `closed (${e.code})`);
      this.scheduleReconnect(false);
    };

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data === 'pong') {
          clearTimeout(pongTimer);
          pongTimer = undefined;
          pingAt = undefined;
        }
        return;
      }
      this.onFrame(ws, requests, new Uint8Array(ev.data as ArrayBuffer));
    };
  }

  private send = async (ws: WebSocket, frame: Uint8Array): Promise<void> => {
    while (mustWait(frame.byteLength, ws.bufferedAmount) && ws.readyState === WebSocket.OPEN) await sleep(2);
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(frame);
    this.sentBytes.set(ws, (this.sentBytes.get(ws) ?? 0) + frame.byteLength);
  };

  private onFrame(ws: WebSocket, requests: Map<number, ActiveRequest>, data: Uint8Array): void {
    let frame;
    try {
      frame = decodeFrame(data);
    } catch {
      return;
    }
    const id = frame.streamId;
    switch (frame.type) {
      case FrameType.REQ_HEAD:
        try {
          requests.set(id, { head: decodeRequestHead(frame.payload), chunks: [], abort: new AbortController() });
        } catch {
          void this.send(ws, encodeFrame(FrameType.RESET, id));
        }
        break;
      case FrameType.REQ_DATA:
        requests.get(id)?.chunks.push(frame.payload.slice()); // the message buffer is reused
        break;
      case FrameType.REQ_END:
        void this.forward(ws, requests, id);
        break;
      case FrameType.RESET: {
        const request = requests.get(id);
        if (request) {
          request.abort.abort();
          requests.delete(id);
        }
        break;
      }
      default:
        break; // response-direction frames make no sense from the relay
    }
  }

  /** Calls the local service for one request and streams its answer back. */
  private async forward(ws: WebSocket, requests: Map<number, ActiveRequest>, id: number): Promise<void> {
    const request = requests.get(id);
    if (!request) return;
    const { head, chunks, abort } = request;
    let headSent = false;
    try {
      const headers = new Headers();
      for (const [k, v] of filterForOrigin(head.headers)) headers.append(k, v);
      headers.set('accept-encoding', 'identity');
      // The local app sees Host: 127.0.0.1:<port>; this tells it the public address. Set, never passed through, so a
      // caller cannot make the app build links to another host.
      headers.set('x-forwarded-host', new URL(this.config.url).host);
      // A dev server closes a kept-alive connection 5 s after its answer, and fetch then loses the end of a large
      // file that is still being read. A connection per request ends with the answer instead.
      headers.set('connection', 'close');
      const response = await fetch(buildTargetUrl(this.target, head.path), {
        method: head.method,
        headers,
        body: head.hasBody ? concat(chunks) : undefined,
        redirect: 'manual',
        signal: abort.signal,
      });
      const responseHead = { status: response.status, headers: filterFromOrigin([...response.headers]) };
      await this.send(ws, encodeFrame(FrameType.RES_HEAD, id, encodeResponseHead(responseHead)));
      headSent = true;
      if (response.body) {
        for await (const chunk of response.body) {
          for (const part of splitChunks(chunk, CHUNK_SIZE))
            await this.send(ws, encodeFrame(FrameType.RES_DATA, id, part));
        }
      }
      await this.send(ws, encodeFrame(FrameType.RES_END, id));
    } catch (e) {
      if (abort.signal.aborted) return;
      this.noteLocalFailure(e);
      if (!headSent) {
        const message = new TextEncoder().encode(localErrorBody(e, this.target));
        const errorHead = encodeResponseHead({ status: 502, headers: [['content-type', 'text/plain; charset=utf-8']] });
        await this.send(ws, encodeFrame(FrameType.RES_HEAD, id, errorHead));
        await this.send(ws, encodeFrame(FrameType.RES_DATA, id, message));
        await this.send(ws, encodeFrame(FrameType.RES_END, id));
      } else {
        await this.send(ws, encodeFrame(FrameType.RESET, id));
      }
    } finally {
      requests.delete(id);
    }
  }
}
