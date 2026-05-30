import { describe, expect, it } from "vitest";
import {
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
  subjectFromObservation,
} from "./index";

const config = {
  apiUrl: "https://api.bls.gov/publicAPI/v2",
  seriesId: "LNS14000000",
  seriesName: "Civilian unemployment rate",
  startYear: 2025,
  endYear: 2026,
  limit: 24,
};

const observation = {
  year: "2026",
  period: "M04",
  periodName: "April",
  latest: "true",
  value: "4.3",
  footnotes: [{}],
};

describe("BLS series observation helpers", () => {
  it("builds ids and parses ids", () => {
    expect(blsObservationSubjectId("LNS14000000", observation)).toBe("bls.series_observation:LNS14000000:2026:M04");
    expect(parseBlsObservationSubjectId("bls.series_observation:LNS14000000:2026:M04")).toEqual({ seriesId: "LNS14000000", year: "2026", period: "M04" });
  });

  it("maps observations to subjects", () => {
    const subject = subjectFromObservation(config, "LNS14000000", observation, "2026-05-30T00:00:00.000Z");
    expect(subject.kind).toBe("bls.series_observation");
    expect(subject.title).toBe("Civilian unemployment rate April 2026");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("latest");
    expect(subject.priority).toBe(1);
    expect(subject.custom?.value).toBe(4.3);
  });

  it("maps values, timestamps, footnotes, and priority", () => {
    expect(readObservationValue("4.3")).toBe(4.3);
    expect(observationTimestamp(observation)).toBe("2026-04-01T00:00:00.000Z");
    expect(observationTimestamp({ ...observation, period: "A01" })).toBe("2026-12-31T00:00:00.000Z");
    expect(isLatest(observation)).toBe(true);
    expect(isPreliminary({ ...observation, latest: undefined, footnotes: [{ code: "P", text: "Preliminary." }] })).toBe(true);
    expect(nativeStatus({ ...observation, latest: undefined, footnotes: [{ code: "P", text: "Preliminary." }] })).toBe("preliminary");
    expect(priorityFromObservation({ ...observation, latest: undefined, footnotes: [{ code: "P", text: "Preliminary." }] })).toBe(2);
    expect(footnoteTexts({ ...observation, footnotes: [{ code: "P", text: "Preliminary." }] })).toEqual(["P: Preliminary."]);
  });

  it("labels and filters observations", () => {
    expect(labelsFromObservation(config, "LNS14000000", observation)).toContain("series:lns14000000");
    expect(matchesConfiguredFilters({ ...config, minValue: 4, maxValue: 5, localQuery: "april" }, "LNS14000000", observation)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, minValue: 5 }, "LNS14000000", observation)).toBe(false);
    expect(matchesFilters(config, "LNS14000000", observation, { labels_all: ["bls", "latest"] })).toBe(true);
    expect(matchesFilters(config, "LNS14000000", observation, { assignee: ["Other"] })).toBe(false);
    expect(listLimit({ limit: 2 }, 24)).toBe(2);
    expect(listLimit({ limit: 500 }, 24)).toBe(24);
  });
});
