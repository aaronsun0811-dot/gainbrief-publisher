import { describe, expect, it } from "vitest";
import { simulatePublishPolicy } from "../server/lib/publish-simulator.mjs";

describe("publish policy simulator", () => {
  it("runs a deterministic fake-data pressure test", () => {
    const result = simulatePublishPolicy(
      {
        accountCount: 3,
        jobCount: 12,
        dailyLimit: 20,
        accountCooldownMinutes: 0,
        publishSpacingMinutes: 5,
        publishBatchSize: 2,
        failureRate: 0,
        seed: "stable",
      },
      {
        accountFailureTripCount: 3,
        accountFailureBackoffMinutes: 30,
        accountFailurePauseMinutes: 120,
        maxAttempts: 3,
      },
    );

    expect(result.summary.published).toBe(12);
    expect(result.summary.terminalFailed).toBe(0);
    expect(result.accountStats).toHaveLength(3);
    expect(result.events[0]).toMatchObject({
      status: "published",
      attempt: 1,
    });
    expect(result.recommendations[0]).toMatchObject({
      id: "stable",
      severity: "info",
    });
    expect(result.recommendations[0].settingsPatch).toBeUndefined();
  });

  it("surfaces failures and pending work under a harsh strategy", () => {
    const result = simulatePublishPolicy(
      {
        accountCount: 1,
        jobCount: 6,
        dailyLimit: 20,
        accountCooldownMinutes: 0,
        publishSpacingMinutes: 0,
        publishBatchSize: 2,
        failureRate: 100,
        maxAttempts: 2,
        seed: "fail",
      },
      {
        accountFailureTripCount: 2,
        accountFailureBackoffMinutes: 10,
        accountFailurePauseMinutes: 30,
      },
    );

    expect(result.summary.published).toBe(0);
    expect(result.summary.failedAttempts).toBeGreaterThan(0);
    expect(result.summary.pausedAccounts + result.summary.blockedTicks).toBeGreaterThan(0);
    expect(result.recommendations.some((item) => item.id === "failure-rate")).toBe(true);
    expect(result.recommendations.find((item) => item.id === "failure-rate")).toMatchObject({
      settingsPatch: { publishBatchSize: 1 },
    });
  });
});
