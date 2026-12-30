import {
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import type { LimitPresentations } from "@t3tools/shared/usageLimits";
import { describe, expect, it } from "vite-plus/test";

import { buildTopQuotaIslandModel, compactPlanBadge } from "./topQuotaIsland.logic";

const NOW = Date.parse("2026-12-26T10:15:00.000Z");

function makeProvider(input: {
  readonly driver: string;
  readonly instanceId?: string;
  readonly email?: string;
  readonly plan?: string;
  readonly usageLimits: ServerProviderUsageLimits;
}): ServerProvider {
  const driver = ProviderDriverKind.make(input.driver);
  return {
    instanceId: ProviderInstanceId.make(input.instanceId ?? input.driver),
    driver,
    displayName: input.driver,
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: {
      status: "authenticated",
      ...(input.email ? { email: input.email } : {}),
      ...(input.plan ? { label: input.plan } : {}),
    },
    checkedAt: "2026-12-26T10:10:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits: input.usageLimits,
  };
}

describe("buildTopQuotaIslandModel", () => {
  it("aggregates Claude (remote) + Codex & Antigravity (local) in Claude -> Codex -> Antigravity order", () => {
    const presentations: LimitPresentations = new Map([
      [
        EnvironmentId.make("env-local"),
        {
          entry: { target: { label: "TFYLL" } },
          serverConfig: {
            providers: [
              makeProvider({
                driver: "codex",
                email: "user@example.com",
                plan: "ChatGPT Business Subscription",
                usageLimits: {
                  checkedAt: "2026-12-26T10:10:00.000Z",
                  windows: [
                    {
                      id: "primary",
                      kind: "session",
                      label: "Session",
                      usedPercent: 100,
                      resetsAt: "2026-12-26T11:08:00.000Z",
                      windowDurationMins: 300,
                    },
                    {
                      id: "secondary",
                      kind: "weekly",
                      label: "Weekly",
                      usedPercent: 20,
                      resetsAt: "2027-01-02T00:00:00.000Z",
                      windowDurationMins: 10080,
                    },
                  ],
                },
              }),
              makeProvider({
                driver: "antigravity",
                email: "user@gmail.com",
                plan: "Google account",
                usageLimits: {
                  checkedAt: "2026-12-26T10:11:00.000Z",
                  windows: [
                    {
                      id: "gemini-5h",
                      kind: "session",
                      label: "Session",
                      usedPercent: 16,
                      resetsAt: "2026-12-26T14:40:00.000Z",
                      windowDurationMins: 300,
                    },
                    {
                      id: "gemini-weekly",
                      kind: "weekly",
                      label: "Weekly",
                      usedPercent: 37,
                      resetsAt: "2026-12-27T17:40:00.000Z",
                      windowDurationMins: 10080,
                    },
                    {
                      id: "3p-5h",
                      kind: "session",
                      label: "Claude and GPT session",
                      usedPercent: 0,
                      windowDurationMins: 300,
                    },
                    {
                      id: "3p-weekly",
                      kind: "weekly",
                      label: "Claude and GPT weekly",
                      usedPercent: 0,
                      windowDurationMins: 10080,
                    },
                  ],
                },
              }),
            ],
          },
        },
      ],
      [
        EnvironmentId.make("env-sydney"),
        {
          entry: { target: { label: "Sydney-Claude" } },
          serverConfig: {
            providers: [
              makeProvider({
                driver: "claudeAgent",
                email: "claude@gmail.com",
                plan: "Claude Pro Subscription",
                usageLimits: {
                  checkedAt: "2026-12-26T10:12:00.000Z",
                  windows: [
                    {
                      id: "five_hour",
                      kind: "session",
                      label: "Session",
                      usedPercent: 0,
                      resetsAt: "2026-12-26T12:50:00.000Z",
                      windowDurationMins: 300,
                    },
                    {
                      id: "seven_day",
                      kind: "weekly",
                      label: "Weekly",
                      usedPercent: 5,
                      resetsAt: "2026-12-30T05:00:00.000Z",
                      windowDurationMins: 10080,
                    },
                  ],
                },
              }),
            ],
          },
        },
      ],
    ]);

    const model = buildTopQuotaIslandModel({ presentations, now: NOW, showUsed: false });
    expect(model.plans.map((p) => p.driver)).toEqual(["claudeAgent", "codex", "antigravity"]);

    const [claude, codex, agy] = model.plans;
    expect(claude?.sessionWindow?.displayedPercent).toBe(100);
    expect(claude?.weeklyWindow?.displayedPercent).toBe(95);
    expect(claude?.environmentLabels).toEqual(["Sydney-Claude"]);
    expect(claude?.planBadge).toBe("Pro");
    expect(claude?.worstTone).toBeNull();

    expect(codex?.sessionWindow?.displayedPercent).toBe(0);
    expect(codex?.weeklyWindow?.displayedPercent).toBe(80);
    expect(codex?.planBadge).toBe("Business");
    expect(codex?.worstTone).toBe("error");

    expect(agy?.sessionWindow?.id).toBe("gemini-5h");
    expect(agy?.sessionWindow?.displayedPercent).toBe(84);
    expect(agy?.weeklyWindow?.id).toBe("gemini-weekly");
    expect(agy?.weeklyWindow?.displayedPercent).toBe(63);
    expect(agy?.allWindows).toHaveLength(4);
    expect(model.latestCheckedAt).toBe("2026-12-26T10:12:00.000Z");
  });

  it("flips displayed percentages when showUsed is true and keeps needsUsageAccess providers visible", () => {
    const presentations: LimitPresentations = new Map([
      [
        EnvironmentId.make("env-local"),
        {
          entry: { target: { label: "TFYLL" } },
          serverConfig: {
            providers: [
              makeProvider({
                driver: "codex",
                usageLimits: {
                  checkedAt: "2026-12-26T10:10:00.000Z",
                  windows: [
                    {
                      id: "primary",
                      kind: "session",
                      label: "Session",
                      usedPercent: 25,
                      windowDurationMins: 300,
                    },
                  ],
                },
              }),
              makeProvider({
                driver: "antigravity",
                usageLimits: {
                  checkedAt: "2026-12-26T10:10:00.000Z",
                  windows: [],
                  needsUsageAccess: true,
                },
              }),
            ],
          },
        },
      ],
    ]);

    const model = buildTopQuotaIslandModel({ presentations, now: NOW, showUsed: true });
    expect(model.plans).toHaveLength(2);
    expect(model.plans[0]?.sessionWindow?.remainingPercent).toBe(75);
    expect(model.plans[0]?.sessionWindow?.displayedPercent).toBe(25);
    expect(model.plans[1]?.needsUsageAccess).toBe(true);
    expect(model.accessPrompts).toHaveLength(1);
    expect(compactPlanBadge("ChatGPT Pro 200 Subscription")).toBe("Pro 200");
  });

  it("shows only the local device's logged-in Antigravity quota when multiple devices use different Antigravity accounts", () => {
    const localEnv = EnvironmentId.make("env-win");
    const remoteMac = EnvironmentId.make("env-mac");
    const remoteSydney = EnvironmentId.make("env-sydney");

    const presentations: LimitPresentations = new Map([
      [
        localEnv,
        {
          entry: { target: { label: "Windows" } },
          serverConfig: {
            providers: [
              makeProvider({
                driver: "antigravity",
                email: "win-agy@gmail.com",
                plan: "Google account",
                usageLimits: {
                  checkedAt: "2026-12-26T10:11:00.000Z",
                  windows: [
                    {
                      id: "gemini-5h",
                      kind: "session",
                      label: "Session",
                      usedPercent: 20,
                      resetsAt: "2026-12-26T14:00:00.000Z",
                      windowDurationMins: 300,
                    },
                    {
                      id: "gemini-weekly",
                      kind: "weekly",
                      label: "Weekly",
                      usedPercent: 30,
                      resetsAt: "2026-12-28T00:00:00.000Z",
                      windowDurationMins: 10080,
                    },
                  ],
                },
              }),
            ],
          },
        },
      ],
      [
        remoteMac,
        {
          entry: { target: { label: "MacBook" } },
          serverConfig: {
            providers: [
              makeProvider({
                driver: "antigravity",
                email: "mac-agy@gmail.com",
                plan: "Google account",
                usageLimits: {
                  checkedAt: "2026-12-26T10:12:00.000Z",
                  windows: [
                    {
                      id: "gemini-5h",
                      kind: "session",
                      label: "Session",
                      usedPercent: 90,
                      resetsAt: "2026-12-26T12:00:00.000Z",
                      windowDurationMins: 300,
                    },
                    {
                      id: "gemini-weekly",
                      kind: "weekly",
                      label: "Weekly",
                      usedPercent: 80,
                      resetsAt: "2026-12-27T00:00:00.000Z",
                      windowDurationMins: 10080,
                    },
                  ],
                },
              }),
            ],
          },
        },
      ],
      [
        remoteSydney,
        {
          entry: { target: { label: "Sydney-Claude" } },
          serverConfig: {
            providers: [
              makeProvider({
                driver: "claudeAgent",
                email: "claude@gmail.com",
                plan: "Claude Pro Subscription",
                usageLimits: {
                  checkedAt: "2026-12-26T10:12:00.000Z",
                  windows: [
                    {
                      id: "five_hour",
                      kind: "session",
                      label: "Session",
                      usedPercent: 10,
                      windowDurationMins: 300,
                    },
                  ],
                },
              }),
            ],
          },
        },
      ],
    ]);

    const onWindows = buildTopQuotaIslandModel({
      presentations,
      now: NOW,
      showUsed: false,
      localEnvironmentId: localEnv,
      requireLocalEnvironmentForLocalOnlyDrivers: true,
    });

    expect(onWindows.plans.map((p) => p.driver)).toEqual(["claudeAgent", "antigravity"]);
    const agyWin = onWindows.plans.find((p) => p.driver === "antigravity");
    expect(agyWin?.email).toBe("win-agy@gmail.com");
    expect(agyWin?.environmentLabels).toEqual(["Windows"]);
    expect(agyWin?.sessionWindow?.displayedPercent).toBe(80);
    expect(agyWin?.weeklyWindow?.displayedPercent).toBe(70);

    // On a device where local Antigravity is not logged in, do not borrow another device's AGY.
    const onSydney = buildTopQuotaIslandModel({
      presentations,
      now: NOW,
      showUsed: false,
      localEnvironmentId: remoteSydney,
      requireLocalEnvironmentForLocalOnlyDrivers: true,
    });
    expect(onSydney.plans.map((p) => p.driver)).toEqual(["claudeAgent"]);

    // While local environment is still resolving on desktop, withhold remote Antigravity.
    const beforeLocalReady = buildTopQuotaIslandModel({
      presentations,
      now: NOW,
      showUsed: false,
      localEnvironmentId: null,
      requireLocalEnvironmentForLocalOnlyDrivers: true,
    });
    expect(beforeLocalReady.plans.map((p) => p.driver)).toEqual(["claudeAgent"]);
  });
});
