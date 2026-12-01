// `@tiling/tally`: anonymous play counts, both ends. Games import this index
// alone — from the page (`createReporter`, the client facts) and from their
// Pages Function (`handleTally`) alike, which is why nothing in the package
// touches the DOM lib (tsconfig.json). Each game keeps its own event contract,
// `apps/<game>/src/analyticsEvent.ts`; see docs/agents/metrics.md.

export { createReporter, type ClientFacts, type Reporter } from "./client";
export {
  handleTally,
  MAX_BODY,
  type AnalyticsDataset,
  type Collector,
  type DataPoint,
} from "./collector";
export { deviceClass, shellKind } from "./device";
export {
  count,
  DEVICES,
  MAX_SECONDS,
  oneOf,
  seconds,
  SHELLS,
  versionOf,
  type DatasetColumn,
  type DeviceClass,
  type ShellKind,
} from "./wire";
