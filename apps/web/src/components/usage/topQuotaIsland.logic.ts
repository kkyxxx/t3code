import {
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
  isProviderAvailable,
} from "@t3tools/contracts";
import {
  type LimitPace,
  type LimitPool,
  type LimitPoolWindow,
  type LimitPresentations,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";

export type TopQuotaTone = "error" | "warning" | null;

export interface TopQuotaIslandWindow {
  readonly id: string;
  readonly kind: ServerProviderUsageWindow["kind"];
  readonly label: string;
  readonly remainingPercent: number;
  readonly displayedPercent: number;
  readonly pace: LimitPace | null;
  readonly paceMarkerPercent: number | null;
  readonly resetsAt: string | undefined;
  readonly tone: TopQuotaTone;
}

export interface TopQuotaIslandAccessPrompt {
  readonly environmentId: EnvironmentId;
  readonly environmentLabel: string;
  readonly instanceId: ProviderInstanceId;
  readonly driver: ServerProvider["driver"];
}

export interface TopQuotaIslandPlan {
  readonly driver: ServerProvider["driver"];
  readonly label: string;
  readonly shortLabel: string;
  readonly accentColor: string;
  readonly environmentLabels: readonly string[];
  readonly planBadge: string | undefined;
  readonly email: string | undefined;
  readonly sessionWindow: TopQuotaIslandWindow | null;
  readonly weeklyWindow: TopQuotaIslandWindow | null;
  readonly allWindows: readonly TopQuotaIslandWindow[];
  readonly worstTone: TopQuotaTone;
  readonly resetCreditsCount: number;
  readonly checkedAt: string | undefined;
  readonly needsUsageAccess: boolean;
  readonly accessPrompt: TopQuotaIslandAccessPrompt | undefined;
}

export interface TopQuotaIslandModel {
  readonly plans: readonly TopQuotaIslandPlan[];
  readonly accessPrompts: readonly TopQuotaIslandAccessPrompt[];
  readonly latestCheckedAt: string | undefined;
}

const DRIVER_PRIORITY: Readonly<Record<string, number>> = {
  claudeAgent: 0,
  codex: 1,
  antigravity: 2,
  cursor: 3,
  opencode: 4,
  grok: 5,
  pi: 6,
  muse: 7,
};

// Devices frequently log into separate Antigravity accounts, so the island only shows
// the local device's own logged-in Antigravity quota instead of pooling remote machines.
const LOCAL_ONLY_DRIVERS: ReadonlySet<string> = new Set(["antigravity"]);

const DRIVER_META: Readonly<
  Record<
    string,
    { readonly label: string; readonly shortLabel: string; readonly accentColor: string }
  >
> = {
  claudeAgent: { label: "Claude", shortLabel: "Claude", accentColor: "#d97757" },
  codex: { label: "Codex", shortLabel: "Codex", accentColor: "#10b981" },
  antigravity: { label: "Antigravity", shortLabel: "AGY", accentColor: "#8c7bd1" },
  cursor: { label: "Cursor", shortLabel: "Cursor", accentColor: "#8b8b8b" },
  opencode: { label: "OpenCode", shortLabel: "OpenCode", accentColor: "#5b9bbd" },
  grok: { label: "Grok", shortLabel: "Grok", accentColor: "#a3a3a3" },
  pi: { label: "Pi", shortLabel: "Pi", accentColor: "#4d9f8a" },
  muse: { label: "Muse", shortLabel: "Muse", accentColor: "#0866ff" },
};

function driverPriority(driver: string): number {
  return DRIVER_PRIORITY[driver] ?? 99;
}

export function compactPlanBadge(rawPlan: string | undefined): string | undefined {
  const trimmed = rawPlan?.trim();
  if (!trimmed) return undefined;
  const cleaned = trimmed
    .replace(/\bSubscription\b/gi, "")
    .replace(/\bAccount\b/gi, "")
    .replace(/^ChatGPT\s+/i, "")
    .replace(/^Claude\s+/i, "")
    .trim();
  return cleaned || trimmed;
}

function windowTone(remaining: number, pace: LimitPace | null): TopQuotaTone {
  if (remaining <= 10) return "error";
  if (remaining <= 20 || (pace === "ahead" && remaining <= 35)) return "warning";
  return null;
}

function combineTone(a: TopQuotaTone, b: TopQuotaTone): TopQuotaTone {
  if (a === "error" || b === "error") return "error";
  if (a === "warning" || b === "warning") return "warning";
  return null;
}

function buildIslandWindow(
  poolWindow: LimitPoolWindow,
  now: number,
  showUsed: boolean,
): TopQuotaIslandWindow {
  const remaining = Math.max(0, Math.min(100, Math.round(poolWindow.remainingPercent)));
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const paceMarker =
    poolWindow.paceRemainingPercent === null
      ? null
      : usageLimitDisplayPercent(poolWindow.paceRemainingPercent, showUsed);
  const nextReset =
    poolWindow.resets.find((entry) => entry.at > now)?.member.window.resetsAt ??
    poolWindow.resets[0]?.member.window.resetsAt ??
    poolWindow.members[0]?.window.resetsAt;
  return {
    id: poolWindow.id,
    kind: poolWindow.kind,
    label: poolWindow.label,
    remainingPercent: remaining,
    displayedPercent: displayed,
    pace: poolWindow.pace,
    paceMarkerPercent: paceMarker,
    resetsAt: nextReset,
    tone: windowTone(remaining, poolWindow.pace),
  };
}

function pickPrimaryWindows(
  driver: ServerProvider["driver"],
  windows: readonly TopQuotaIslandWindow[],
): {
  readonly sessionWindow: TopQuotaIslandWindow | null;
  readonly weeklyWindow: TopQuotaIslandWindow | null;
} {
  // Primary 5h/session window (Antigravity windows are already sorted with Gemini first).
  const sessionWindow = windows.find((w) => w.kind === "session") ?? null;

  // For Claude, prefer the general `seven_day` allowance over model-scoped weekly rows.
  const weeklyWindow =
    (driver === "claudeAgent"
      ? windows.find((w) => w.kind === "weekly" && w.id === "seven_day")
      : undefined) ??
    windows.find((w) => w.kind === "weekly") ??
    null;

  if (sessionWindow || weeklyWindow) {
    return { sessionWindow, weeklyWindow };
  }

  // Fallback for plans that only expose monthly or other windows (e.g. Free/Go or Cursor).
  return {
    sessionWindow: windows[0] ?? null,
    weeklyWindow: windows[1] ?? null,
  };
}

function poolToPlan(pool: LimitPool, now: number, showUsed: boolean): TopQuotaIslandPlan {
  const meta = DRIVER_META[pool.driver] ?? {
    label: String(pool.driver),
    shortLabel: String(pool.driver),
    accentColor: "var(--foreground)",
  };
  const allWindows = displayLimitWindows(pool).map((w) => buildIslandWindow(w, now, showUsed));
  const { sessionWindow, weeklyWindow } = pickPrimaryWindows(pool.driver, allWindows);

  const envLabels = new Set<string>();
  let planBadge: string | undefined;
  let email: string | undefined;
  let resetCreditsCount = 0;
  let latestMs = Number.NEGATIVE_INFINITY;
  let checkedAt: string | undefined;

  for (const account of pool.accounts) {
    for (const env of account.environments) {
      if (env.label.trim()) envLabels.add(env.label.trim());
    }
    if (!planBadge && account.plan) planBadge = compactPlanBadge(account.plan);
    if (!email && account.email) email = account.email;
    resetCreditsCount += account.limits.resetCredits?.availableCount ?? 0;
    const parsed = Date.parse(account.limits.checkedAt);
    if (Number.isFinite(parsed) && parsed > latestMs) {
      latestMs = parsed;
      checkedAt = account.limits.checkedAt;
    }
  }

  const worstTone = combineTone(sessionWindow?.tone ?? null, weeklyWindow?.tone ?? null);

  return {
    driver: pool.driver,
    label: meta.label,
    shortLabel: meta.shortLabel,
    accentColor: meta.accentColor,
    environmentLabels: [...envLabels],
    planBadge,
    email,
    sessionWindow,
    weeklyWindow,
    allWindows,
    worstTone,
    resetCreditsCount,
    checkedAt,
    needsUsageAccess: false,
    accessPrompt: undefined,
  };
}

function filterPresentationsForIsland(
  presentations: LimitPresentations,
  localEnvironmentId: EnvironmentId | null | undefined,
  requireLocalEnvironmentForLocalOnlyDrivers: boolean,
): LimitPresentations {
  if (localEnvironmentId == null && !requireLocalEnvironmentForLocalOnlyDrivers) {
    return presentations;
  }
  const filtered = new Map<
    EnvironmentId,
    LimitPresentations extends ReadonlyMap<EnvironmentId, infer V> ? V : never
  >();
  for (const [environmentId, presentation] of presentations) {
    const serverConfig = presentation.serverConfig;
    if (serverConfig === null) {
      filtered.set(environmentId, presentation);
      continue;
    }
    const isLocalEnvironment = localEnvironmentId != null && environmentId === localEnvironmentId;
    const providers = serverConfig.providers.filter((provider) => {
      if (!LOCAL_ONLY_DRIVERS.has(provider.driver)) return true;
      return isLocalEnvironment && provider.auth.status !== "unauthenticated";
    });
    const usageLimitSources = serverConfig.usageLimitSources?.map((source) => ({
      ...source,
      accounts: source.accounts.filter((account) => !LOCAL_ONLY_DRIVERS.has(account.driver)),
    }));
    filtered.set(environmentId, {
      ...presentation,
      serverConfig: {
        ...serverConfig,
        providers,
        ...(usageLimitSources !== undefined ? { usageLimitSources } : {}),
      },
    });
  }
  return filtered;
}

export function buildTopQuotaIslandModel(input: {
  readonly presentations: LimitPresentations;
  readonly now: number;
  readonly showUsed: boolean;
  readonly localEnvironmentId?: EnvironmentId | null | undefined;
  readonly requireLocalEnvironmentForLocalOnlyDrivers?: boolean | undefined;
}): TopQuotaIslandModel {
  const {
    presentations,
    now,
    showUsed,
    localEnvironmentId,
    requireLocalEnvironmentForLocalOnlyDrivers = false,
  } = input;
  const scopedPresentations = filterPresentationsForIsland(
    presentations,
    localEnvironmentId,
    requireLocalEnvironmentForLocalOnlyDrivers,
  );
  const accounts = collectLimitAccounts(scopedPresentations);
  const pools = collectLimitPools(accounts, now);

  const planByDriver = new Map<ServerProvider["driver"], TopQuotaIslandPlan>();
  for (const pool of pools) {
    const plan = poolToPlan(pool, now, showUsed);
    if (plan.allWindows.length > 0) {
      planByDriver.set(pool.driver, plan);
    }
  }

  // Also collect enabled providers waiting on usageAccess authorization so they don't vanish silently.
  const accessPrompts: TopQuotaIslandAccessPrompt[] = [];
  for (const [environmentId, presentation] of scopedPresentations) {
    const environmentLabel = presentation.entry.target.label;
    for (const provider of presentation.serverConfig?.providers ?? []) {
      if (!provider.enabled || !provider.installed || !isProviderAvailable(provider)) continue;
      if (!provider.usageLimits?.needsUsageAccess) continue;
      const prompt: TopQuotaIslandAccessPrompt = {
        environmentId,
        environmentLabel,
        instanceId: provider.instanceId,
        driver: provider.driver,
      };
      accessPrompts.push(prompt);
      if (!planByDriver.has(provider.driver)) {
        const meta = DRIVER_META[provider.driver] ?? {
          label: provider.displayName?.trim() || String(provider.driver),
          shortLabel: provider.displayName?.trim() || String(provider.driver),
          accentColor: "var(--foreground)",
        };
        planByDriver.set(provider.driver, {
          driver: provider.driver,
          label: meta.label,
          shortLabel: meta.shortLabel,
          accentColor: meta.accentColor,
          environmentLabels: environmentLabel ? [environmentLabel] : [],
          planBadge: compactPlanBadge(provider.auth.label),
          email: provider.auth.email ?? undefined,
          sessionWindow: null,
          weeklyWindow: null,
          allWindows: [],
          worstTone: null,
          resetCreditsCount: 0,
          checkedAt: provider.usageLimits.checkedAt,
          needsUsageAccess: true,
          accessPrompt: prompt,
        });
      }
    }
  }

  const plans = [...planByDriver.values()].sort(
    (left, right) =>
      driverPriority(left.driver) - driverPriority(right.driver) ||
      left.label.localeCompare(right.label),
  );

  let latestMs = Number.NEGATIVE_INFINITY;
  let latestCheckedAt: string | undefined;
  for (const plan of plans) {
    if (!plan.checkedAt) continue;
    const ms = Date.parse(plan.checkedAt);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latestCheckedAt = plan.checkedAt;
    }
  }

  return {
    plans,
    accessPrompts,
    latestCheckedAt,
  };
}
