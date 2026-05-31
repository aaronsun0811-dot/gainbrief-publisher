import { describe, expect, it } from "vitest";
import {
  chooseAccountForPublish,
  localDayKey,
  usageForAccounts,
} from "../server/lib/publish-selection.mjs";

const day = localDayKey();
const isoAt = (hour, minute = 0) => `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000+08:00`;

function account(id, extra = {}) {
  return {
    id,
    label: id.toUpperCase(),
    tokenPrefix: id,
    createdAt: isoAt(8, id.charCodeAt(0) % 10),
    dailyLimit: 5,
    enabled: true,
    ...extra,
  };
}

function success(accountId, hour, minute = 0) {
  return {
    id: `${accountId}-${hour}-${minute}`,
    type: "publish_success",
    accountId,
    createdAt: isoAt(hour, minute),
  };
}

function failure(accountId, hour, minute = 0) {
  return {
    id: `${accountId}-fail-${hour}-${minute}`,
    type: "publish_failed",
    accountId,
    createdAt: isoAt(hour, minute),
    message: "token failed",
  };
}

describe("publish account rotation", () => {
  it("finishes the current round before entering the next round", () => {
    const accounts = [account("a"), account("b"), account("c")];
    const job = { autoAssign: true };

    expect(
      chooseAccountForPublish(job, accounts, [success("a", 9)]).account?.id,
    ).toBe("b");

    expect(
      chooseAccountForPublish(job, accounts, [
        success("a", 9),
        success("b", 10),
      ]).account?.id,
    ).toBe("c");

    expect(
      chooseAccountForPublish(job, accounts, [
        success("a", 9),
        success("b", 10),
        success("c", 11),
      ]).account?.id,
    ).toBe("a");
  });

  it("filters account groups before calculating the round", () => {
    const accounts = [
      account("a", { group: "macro" }),
      account("b", { group: "macro" }),
      account("c", { group: "general" }),
    ];
    const job = { autoAssign: true, accountGroup: "macro" };

    expect(
      chooseAccountForPublish(job, accounts, [success("a", 9)]).account?.id,
    ).toBe("b");
  });

  it("marks accounts unavailable after consecutive failures trip the breaker", () => {
    const accounts = [account("a"), account("b")];
    const logs = [failure("a", 11, 3), failure("a", 11, 2), failure("a", 11, 1)];

    const usage = usageForAccounts(accounts, logs, day, { failureTripCount: 3 });
    expect(usage.find((item) => item.account.id === "a")?.available).toBe(false);
    expect(chooseAccountForPublish({ autoAssign: true }, accounts, logs).account?.id).toBe("b");
  });

  it("temporarily slows down accounts after a publish failure", () => {
    const accounts = [account("a"), account("b")];
    const logs = [failure("a", 11)];
    const usage = usageForAccounts(accounts, logs, day, {
      failureBackoffMinutes: 30,
      now: new Date(isoAt(11, 10)).getTime(),
    });
    const accountA = usage.find((item) => item.account.id === "a");

    expect(accountA?.available).toBe(false);
    expect(accountA?.health?.slowedDown).toBe(true);
    expect(chooseAccountForPublish({ autoAssign: true }, accounts, logs, {
      failureBackoffMinutes: 30,
      now: new Date(isoAt(11, 10)).getTime(),
    }).account?.id).toBe("b");
  });

  it("lets paused accounts return after the failure pause window", () => {
    const accounts = [account("a"), account("b")];
    const logs = [failure("a", 11, 3), failure("a", 11, 2), failure("a", 11, 1)];
    const pausedUsage = usageForAccounts(accounts, logs, day, {
      failureTripCount: 3,
      failurePauseMinutes: 60,
      now: new Date(isoAt(11, 20)).getTime(),
    });
    const resumedUsage = usageForAccounts(accounts, logs, day, {
      failureTripCount: 3,
      failurePauseMinutes: 60,
      now: new Date(isoAt(12, 10)).getTime(),
    });

    expect(pausedUsage.find((item) => item.account.id === "a")?.available).toBe(false);
    expect(pausedUsage.find((item) => item.account.id === "a")?.health?.autoPaused).toBe(true);
    expect(resumedUsage.find((item) => item.account.id === "a")?.available).toBe(true);
  });
});
