import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-bls-series-observations";
const VERSION = "0.1.0";
const SUBJECT_KIND = "bls.series_observation";
const DEFAULT_API_URL = "https://api.bls.gov/publicAPI/v2";
const DEFAULT_SERIES_ID = "LNS14000000";
const DEFAULT_SERIES_NAME = "Civilian unemployment rate";

interface Config {
  apiUrl: string;
  seriesId: string;
  seriesName: string;
  startYear: number;
  endYear: number;
  minValue?: number;
  maxValue?: number;
  localQuery?: string;
  limit: number;
}

interface BlsFootnote {
  code?: string;
  text?: string;
}

interface BlsObservation {
  year: string;
  period: string;
  periodName: string;
  value: string;
  latest?: string;
  footnotes?: BlsFootnote[];
}

interface BlsSeries {
  seriesID: string;
  data?: BlsObservation[];
}

interface BlsResponse {
  status?: string;
  message?: string[];
  Results?: {
    series?: BlsSeries[];
  };
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeApiUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readYear(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= 1900 && value <= 2100 ? value : fallback;
}

function readNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : undefined;
}

function readObservationValue(raw: string | undefined): number {
  const value = Number.parseFloat(raw ?? "0");
  return Number.isFinite(value) ? value : 0;
}

function readConfig(now = new Date()): Config {
  const currentYear = now.getUTCFullYear();
  const startYear = readYear(optionalEnv("BLS_SERIES_OBSERVATIONS_START_YEAR"), currentYear - 1);
  const endYear = readYear(optionalEnv("BLS_SERIES_OBSERVATIONS_END_YEAR"), currentYear);
  return {
    apiUrl: normalizeApiUrl(optionalEnv("BLS_SERIES_OBSERVATIONS_API_URL"), DEFAULT_API_URL),
    seriesId: optionalEnv("BLS_SERIES_OBSERVATIONS_SERIES_ID") ?? DEFAULT_SERIES_ID,
    seriesName: optionalEnv("BLS_SERIES_OBSERVATIONS_SERIES_NAME") ?? DEFAULT_SERIES_NAME,
    startYear: Math.min(startYear, endYear),
    endYear: Math.max(startYear, endYear),
    minValue: readNumber(optionalEnv("BLS_SERIES_OBSERVATIONS_MIN_VALUE")),
    maxValue: readNumber(optionalEnv("BLS_SERIES_OBSERVATIONS_MAX_VALUE")),
    localQuery: optionalEnv("BLS_SERIES_OBSERVATIONS_LOCAL_QUERY"),
    limit: readPositiveInt(optionalEnv("BLS_SERIES_OBSERVATIONS_LIMIT"), 24, 100),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function blsObservationSubjectId(seriesId: string, observation: BlsObservation): string {
  return `${SUBJECT_KIND}:${encodePart(seriesId)}:${encodePart(observation.year)}:${encodePart(observation.period)}`;
}

function parseBlsObservationSubjectId(id: string): { seriesId: string; year: string; period: string } {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const parts = raw.split(":");
  const seriesId = decodePart(parts[0] ?? "").trim();
  const year = decodePart(parts[1] ?? "").trim();
  const period = decodePart(parts[2] ?? "").trim();
  if (!seriesId || !/^\d{4}$/.test(year) || !/^[A-Z]\d{2}$/.test(period)) {
    throw new Error(`expected id '${SUBJECT_KIND}:<series_id>:<year>:<period>', got '${id}'`);
  }
  return { seriesId, year, period };
}

function normalized(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function isLatest(observation: BlsObservation): boolean {
  return observation.latest === "true" || observation.latest === "1";
}

function isPreliminary(observation: BlsObservation): boolean {
  return (observation.footnotes ?? []).some((footnote) => `${footnote.code ?? ""} ${footnote.text ?? ""}`.toLowerCase().includes("preliminary"));
}

function nativeStatus(observation: BlsObservation): string {
  if (isPreliminary(observation)) return "preliminary";
  if (isLatest(observation)) return "latest";
  return "published";
}

function statusFromObservation(observation: BlsObservation): SubjectStatus {
  return nativeStatus(observation) === "preliminary" ? "in-progress" : "ready";
}

function priorityFromObservation(observation: BlsObservation): number {
  if (isLatest(observation)) return 1;
  if (isPreliminary(observation)) return 2;
  return 3;
}

function observationTimestamp(observation: BlsObservation, fallback = new Date().toISOString()): string {
  if (!/^\d{4}$/.test(observation.year)) return fallback;
  if (/^M(0[1-9]|1[0-2])$/.test(observation.period)) {
    return `${observation.year}-${observation.period.slice(1)}-01T00:00:00.000Z`;
  }
  if (observation.period === "A01") return `${observation.year}-12-31T00:00:00.000Z`;
  return `${observation.year}-01-01T00:00:00.000Z`;
}

function footnoteTexts(observation: BlsObservation): string[] {
  return (observation.footnotes ?? [])
    .map((footnote) => [footnote.code, footnote.text].filter(Boolean).join(": "))
    .filter((text) => text.length > 0);
}

function labelsFromObservation(config: Config, seriesId: string, observation: BlsObservation): string[] {
  const labels = new Set<string>([
    "bls",
    "labor-statistics",
    "time-series",
    nativeStatus(observation),
    `series:${normalized(seriesId) ?? "unknown"}`,
    `year:${observation.year}`,
    `period:${normalized(observation.period) ?? "unknown"}`,
  ]);
  const seriesName = normalized(config.seriesName);
  if (seriesName) labels.add(`series-name:${seriesName}`);
  return [...labels];
}

function subjectFromObservation(config: Config, seriesId: string, observation: BlsObservation, fetchedAt = new Date().toISOString()): Subject {
  const value = readObservationValue(observation.value);
  return {
    id: blsObservationSubjectId(seriesId, observation),
    kind: SUBJECT_KIND,
    title: `${config.seriesName} ${observation.periodName} ${observation.year}`,
    description: `${config.seriesName} (${seriesId}) ${observation.periodName} ${observation.year}: ${observation.value}`,
    status: statusFromObservation(observation),
    created_at: observationTimestamp(observation, fetchedAt),
    updated_at: fetchedAt,
    labels: labelsFromObservation(config, seriesId, observation),
    assignee: "BLS",
    url: "https://www.bls.gov/developers/",
    native_status: nativeStatus(observation),
    priority: priorityFromObservation(observation),
    custom: {
      series_id: seriesId,
      series_name: config.seriesName,
      year: observation.year,
      period: observation.period,
      period_name: observation.periodName,
      value,
      raw_value: observation.value,
      latest: isLatest(observation),
      footnotes: footnoteTexts(observation),
      raw: observation,
    },
  };
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (value === undefined || !Number.isFinite(value) || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

function matchesConfiguredFilters(config: Config, seriesId: string, observation: BlsObservation): boolean {
  const value = readObservationValue(observation.value);
  if (config.minValue !== undefined && value < config.minValue) return false;
  if (config.maxValue !== undefined && value > config.maxValue) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [
    seriesId,
    config.seriesName,
    observation.year,
    observation.period,
    observation.periodName,
    observation.value,
    nativeStatus(observation),
    ...footnoteTexts(observation),
  ].filter((candidate) => candidate !== undefined).join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, seriesId: string, observation: BlsObservation, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, seriesId, observation)) return false;
  const subject = subjectFromObservation(config, seriesId, observation);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class BlsSeriesClient {
  constructor(private readonly config: Config) {}

  async requestJson(seriesId: string, startYear: number, endYear: number): Promise<BlsResponse> {
    const url = new URL(`${this.config.apiUrl}/timeseries/data/${encodeURIComponent(seriesId)}`);
    url.searchParams.set("startyear", String(startYear));
    url.searchParams.set("endyear", String(endYear));
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`BLS Public Data API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    const parsed = JSON.parse(text) as BlsResponse;
    if (parsed.status && parsed.status !== "REQUEST_SUCCEEDED") {
      throw new Error(`BLS Public Data API request failed: ${(parsed.message ?? []).join("; ") || parsed.status}`);
    }
    return parsed;
  }

  async list(): Promise<{ seriesId: string; observations: BlsObservation[] }> {
    const response = await this.requestJson(this.config.seriesId, this.config.startYear, this.config.endYear);
    const series = response.Results?.series?.[0];
    return { seriesId: series?.seriesID ?? this.config.seriesId, observations: (series?.data ?? []).slice(0, this.config.limit) };
  }

  async get(seriesId: string, year: string, period: string): Promise<BlsObservation> {
    const numericYear = Number.parseInt(year, 10);
    const response = await this.requestJson(seriesId, numericYear, numericYear);
    const series = response.Results?.series?.[0];
    const observation = (series?.data ?? []).find((candidate) => candidate.year === year && candidate.period === period);
    if (!observation) throw new Error(`BLS observation not found: ${seriesId} ${year} ${period}`);
    return observation;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: BlsSeriesClient; config: Config } | null = null;
  const runtime = (): { client: BlsSeriesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new BlsSeriesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const { seriesId, observations } = await client.list();
      return {
        subjects: observations
          .filter((observation) => matchesFilters(config, seriesId, observation, params))
          .map((observation) => subjectFromObservation(config, seriesId, observation))
          .slice(0, listLimit(params, config.limit)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      const parsed = parseBlsObservationSubjectId(params.id);
      return subjectFromObservation(config, parsed.seriesId, await client.get(parsed.seriesId, parsed.year, parsed.period));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["latest", "preliminary", "published"],
        status_dispatch_hints: [
          { native_status: "latest", status: "ready" },
          { native_status: "preliminary", status: "in-progress" },
          { native_status: "published", status: "ready" },
        ],
        custom_fields: ["series_id", "series_name", "year", "period", "period_name", "value", "raw_value", "latest", "footnotes", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  BlsSeriesClient,
  blsObservationSubjectId,
  footnoteTexts,
  isLatest,
  isPreliminary,
  labelsFromObservation,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  observationTimestamp,
  parseBlsObservationSubjectId,
  priorityFromObservation,
  readObservationValue,
  statusFromObservation,
  subjectFromObservation,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "BLS time-series observation subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "BLS_SERIES_OBSERVATIONS_API_URL", description: `Optional BLS Public Data API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "BLS_SERIES_OBSERVATIONS_SERIES_ID", description: `Optional BLS series ID. Defaults to ${DEFAULT_SERIES_ID}.`, required: false },
    { name: "BLS_SERIES_OBSERVATIONS_SERIES_NAME", description: `Optional display name for the configured BLS series. Defaults to ${DEFAULT_SERIES_NAME}.`, required: false },
    { name: "BLS_SERIES_OBSERVATIONS_START_YEAR", description: "Optional inclusive start year. Defaults to previous calendar year.", required: false },
    { name: "BLS_SERIES_OBSERVATIONS_END_YEAR", description: "Optional inclusive end year. Defaults to current calendar year.", required: false },
    { name: "BLS_SERIES_OBSERVATIONS_MIN_VALUE", description: "Optional local minimum numeric observation value filter.", required: false },
    { name: "BLS_SERIES_OBSERVATIONS_MAX_VALUE", description: "Optional local maximum numeric observation value filter.", required: false },
    { name: "BLS_SERIES_OBSERVATIONS_LOCAL_QUERY", description: "Optional local text query applied to observations after fetch.", required: false },
    { name: "BLS_SERIES_OBSERVATIONS_LIMIT", description: "Optional maximum observation count from 1 to 100. Defaults to 24.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
