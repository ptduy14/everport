export const PRODUCT_NAME = 'everport';

export { normalizeTarget, shortTarget, InvalidTargetError } from './target.js';
export { typedUrlName, urlFixedText, urlInput } from './tunnel-url.js';
export { EverportError, toEverportError, type EverportErrorCode } from './errors.js';
export { EventBus, type EverportEvent, type EverportEventType, type EverportEventListener } from './events.js';
export { FileLogger, localStamp, nullLogger, type Logger } from './logger.js';
export { createLayout, resolveDataDir, joinPath, type Layout, type PathEnv } from './paths.js';
export type * from './ports.js';
export { NodeFileSystem } from './adapters/node-fs.js';
export { FetchHttpClient } from './adapters/node-http.js';
export { NodeLocalProbe } from './adapters/node-local-probe.js';
export { NodeProcessTable, windowsAgentCommandLine } from './adapters/node-process-table.js';
export {
  ConfigStore,
  configSchema,
  relaySchema,
  tunnelSchema,
  emptyConfig,
  findTunnel,
  migrate,
  labelTooLong,
  maxTunnelNameLength,
  MAX_LABEL,
  MAX_TUNNEL_NAME,
  MAX_URL_NAME,
  NAME_PATTERN,
  type Config,
  type RelayConfig,
  type Tunnel,
} from './config-store.js';
export { FileLock, startedBeforeBoot, type Release } from './lock.js';
export { classifyPorts, type PortSnapshot, type PortGroup, type PortCandidate } from './port-classifier.js';
export { scanPorts, candidateTarget, type ScanOptions } from './port-scan.js';
export { NodePortScanner } from './adapters/node-port-scanner.js';
export { withWaitTiming, sumWaitMs, WAIT_PREFIX } from './timing.js';
export {
  NodeWranglerRunner,
  resolveNpx,
  PREPARING_MESSAGE,
  type NpxCommand,
  type NodeWranglerOptions,
} from './adapters/node-wrangler.js';
export { NodeRelayProbe } from './adapters/node-relay-probe.js';
export {
  WRANGLER_VERSION,
  MIN_NODE,
  MIN_NODE_LABEL,
  NODE_TOO_OLD_HINT,
  isSupportedNode,
  wranglerNeedsNewerNode,
  isAuthFailure,
  parseLoggedIn,
  parsePreviewJson,
  parseWorkerState,
  previewMissing,
  summarizeFailure,
  wranglerError,
  type PreviewInfo,
  type WorkerState,
} from './relay/wrangler.js';
export { defaultRandomHex, normalizeTunnelName } from './relay/names.js';
export { loadOrCreateRelaySecret } from './relay/secret.js';
export {
  RelayDeployer,
  type CreatedTunnel,
  type NewTunnels,
  type RelayDeployerDeps,
  type TunnelHealth,
} from './relay/relay-deployer.js';
export {
  Everport,
  type AddInput,
  type DoctorCheck,
  type EverportDeps,
  type StopOutcome,
  type TunnelState,
  type TunnelStatus,
  type UpOptions,
  type UrlChange,
} from './everport.js';
