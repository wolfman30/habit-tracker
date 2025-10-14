import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2024-05-01T15:30:00Z"));
  window.__HABIT_APP_DISABLE_AUTO_START__ = true;
});

afterEach(() => {
  vi.useRealTimers();
  delete window.__HABIT_APP_DISABLE_AUTO_START__;
  vi.resetModules();
});

describe("timezone helpers", () => {
  test("getSupportedTimeZones falls back when supportedValuesOf is unavailable", async () => {
    const originalIntl = globalThis.Intl;
    const minimalIntl = { DateTimeFormat: originalIntl.DateTimeFormat };
    globalThis.Intl = minimalIntl;
    window.Intl = minimalIntl;

    const module = await import("../../public/app.js");

    expect(module.getSupportedTimeZones()).toEqual([
      "UTC",
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Los_Angeles",
      "Europe/London",
      "Europe/Paris",
      "Asia/Tokyo",
      "Asia/Singapore",
      "Australia/Sydney",
    ]);

    globalThis.Intl = originalIntl;
    window.Intl = originalIntl;
  });

  test("getSupportedTimeZones uses Intl.supportedValuesOf when available", async () => {
    const originalSupportedValuesOf = Intl.supportedValuesOf;
    if (!originalSupportedValuesOf) {
      Object.defineProperty(Intl, "supportedValuesOf", {
        configurable: true,
        writable: true,
        value: () => [],
      });
    }

    const spy = vi
      .spyOn(Intl, "supportedValuesOf")
      .mockReturnValue(["UTC", "Asia/Kolkata"]);

    const module = await import("../../public/app.js");

    expect(module.getSupportedTimeZones()).toEqual(["UTC", "Asia/Kolkata"]);

    spy.mockRestore();
    if (!originalSupportedValuesOf) {
      delete Intl.supportedValuesOf;
    }
  });

  test("computeNextMidnight returns the next midnight for a zone", async () => {
    const module = await import("../../public/app.js");
    const next = module.computeNextMidnight("UTC");
    expect(next?.toISOString()).toBe("2024-05-02T00:00:00.000Z");
  });

  test("formatTimeZoneOption returns the original label for invalid zones", async () => {
    const module = await import("../../public/app.js");
    expect(module.formatTimeZoneOption("Not/AZone")).toBe("Not/AZone");
  });

  test("formatRelativeDuration handles non-positive values", async () => {
    const module = await import("../../public/app.js");
    expect(module.formatRelativeDuration(-1000)).toBe("soon");
  });
});
