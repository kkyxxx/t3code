import { useAtomValue } from "@effect/atom-react";
import {
  LIMITS_AUTO_REFRESH_INTERVAL_MS,
  nextUsageLimitsRefreshAt,
  refreshUsageLimits,
} from "@t3tools/client-runtime/state/usage";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, LockKeyholeIcon, TicketIcon } from "lucide-react";
import { useGT, useMessages } from "gt-react";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import {
  updateClientSettings,
  useClientSettings,
  usePrimarySettings,
} from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { serverEnvironment } from "../../state/server";
import { expectsPrimaryEnvironment } from "../../state/shell";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatShortTimestamp, formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { RefreshIcon } from "../ui/refresh-icon";
import {
  type TopQuotaIslandAccessPrompt,
  type TopQuotaIslandPlan,
  type TopQuotaIslandWindow,
  type TopQuotaTone,
  buildTopQuotaIslandModel,
} from "./topQuotaIsland.logic";
import { UsageAccessDialog } from "./UsageAccessDialog";
import { PaceIcon } from "./UsageLimits";
import { readUsagePagePreferences, saveUsagePagePreferences } from "./usagePagePreferences";

const AUTO_REFRESH_INTERVAL_MS = LIMITS_AUTO_REFRESH_INTERVAL_MS;
const AUTO_REFRESH_TIMER_MARGIN_MS = 1_000;

function openUsageLimitsPage() {
  saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
}

function toneTextClass(tone: TopQuotaTone): string {
  if (tone === "error") return "text-rose-600 dark:text-rose-400";
  if (tone === "warning") return "text-amber-600 dark:text-amber-400";
  return "text-foreground";
}

function toneBarColor(tone: TopQuotaTone, accentColor: string): string {
  if (tone === "error") return "#f43f5e";
  if (tone === "warning") return "#f59e0b";
  return accentColor;
}

function MicroBar({
  percent,
  color,
  className,
}: {
  readonly percent: number;
  readonly color: string;
  readonly className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative block h-[2.5px] overflow-hidden rounded-full bg-foreground/12 dark:bg-white/14",
        className,
      )}
    >
      {clamped > 0 ? (
        <span
          className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
          style={{ width: `${clamped}%`, backgroundColor: color }}
        />
      ) : null}
    </span>
  );
}

function PlanCapsuleSegment({
  plan,
  compactOnlySession,
}: {
  readonly plan: TopQuotaIslandPlan;
  readonly compactOnlySession: boolean;
}) {
  const gt = useGT();
  const primary = plan.sessionWindow;
  const weekly = plan.weeklyWindow;

  if (plan.needsUsageAccess) {
    return (
      <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 text-muted-foreground">
        <ProviderInstanceIcon
          driverKind={plan.driver}
          displayName={plan.label}
          size="compact"
          iconClassName="size-3.5 opacity-80"
        />
        <span className="text-[11px] leading-none font-medium tabular-nums">--</span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1.5 px-1.5 py-0.5"
      title={
        primary && weekly
          ? gt`${{ plan: plan.label }} · 5h ${{ session: primary.displayedPercent }}% · Weekly ${{ weekly: weekly.displayedPercent }}%`
          : plan.label
      }
    >
      <ProviderInstanceIcon
        driverKind={plan.driver}
        displayName={plan.label}
        size="compact"
        iconClassName="size-3.5 shrink-0"
      />
      <span className="flex flex-col items-start justify-center gap-[3px]">
        <span className="flex items-baseline gap-1 text-[11px] leading-none font-medium tabular-nums">
          {primary ? (
            <span className={cn("font-semibold", toneTextClass(primary.tone))}>
              {primary.displayedPercent}%
            </span>
          ) : null}
          {!compactOnlySession && weekly ? (
            <>
              {primary ? (
                <span aria-hidden="true" className="text-[9px] text-muted-foreground/55">
                  /
                </span>
              ) : null}
              <span
                className={cn(
                  "hidden @[440px]/top-quota-host:inline",
                  weekly.tone ? toneTextClass(weekly.tone) : "text-muted-foreground",
                )}
              >
                {weekly.displayedPercent}%
              </span>
            </>
          ) : null}
        </span>
        <span className="flex items-center gap-1">
          {primary ? (
            <MicroBar
              percent={primary.displayedPercent}
              color={toneBarColor(primary.tone, plan.accentColor)}
              className="w-6"
            />
          ) : null}
          {!compactOnlySession && weekly ? (
            <MicroBar
              percent={weekly.displayedPercent}
              color={toneBarColor(weekly.tone, plan.accentColor)}
              className="hidden w-6 opacity-80 @[440px]/top-quota-host:block"
            />
          ) : null}
        </span>
      </span>
    </span>
  );
}

function localizedWindowLabel(
  driver: TopQuotaIslandPlan["driver"],
  window: TopQuotaIslandWindow,
  gt: ReturnType<typeof useGT>,
): string {
  const lowerId = window.id.toLowerCase();
  if (driver === "antigravity") {
    if (lowerId === "gemini-5h") return gt`Gemini 5h`;
    if (lowerId === "gemini-weekly") return gt`Gemini Weekly`;
    if (lowerId === "3p-5h") return gt`Claude & GPT 5h`;
    if (lowerId === "3p-weekly") return gt`Claude & GPT Weekly`;
  }
  if (window.kind === "session" && window.label === "Session") {
    return gt`5-hour`;
  }
  if (window.kind === "weekly" && window.label === "Weekly") {
    return gt`Weekly`;
  }
  if (window.kind === "monthly" && window.label === "Monthly") {
    return gt`Monthly`;
  }
  return window.label;
}

function ExpandedWindowRow({
  driver,
  accentColor,
  window,
  now,
  showUsed,
}: {
  readonly driver: TopQuotaIslandPlan["driver"];
  readonly accentColor: string;
  readonly window: TopQuotaIslandWindow;
  readonly now: number;
  readonly showUsed: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const label = localizedWindowLabel(driver, window, gt);
  const resetsIn = window.resetsAt
    ? formatResetsIn(
        {
          id: window.id,
          kind: window.kind,
          label: window.label,
          usedPercent: 100 - window.remainingPercent,
          resetsAt: window.resetsAt,
        },
        now,
        m,
      )
    : null;
  const resetClock = window.resetsAt
    ? formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)
    : null;
  const fillColor = toneBarColor(window.tone, accentColor);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium text-foreground/90">{label}</span>
          {resetsIn ? (
            <span
              className="truncate text-[11px] text-muted-foreground tabular-nums"
              title={resetClock ?? undefined}
            >
              {resetsIn}
              {resetClock ? ` · ${resetClock}` : ""}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
          {window.pace ? <PaceIcon pace={window.pace} /> : null}
          <span className={cn("font-semibold", toneTextClass(window.tone))}>
            {window.displayedPercent}%
          </span>
          <span className="text-[10px] text-muted-foreground">
            {showUsed ? gt`used` : gt`left`}
          </span>
        </div>
      </div>
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-foreground/10 dark:bg-white/10">
        {window.displayedPercent > 0 ? (
          <div
            className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
            style={{ width: `${window.displayedPercent}%`, backgroundColor: fillColor }}
          />
        ) : null}
        {window.paceMarkerPercent !== null ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground/75"
            style={{ left: `clamp(2px, ${window.paceMarkerPercent}%, calc(100% - 2px))` }}
          />
        ) : null}
      </div>
    </div>
  );
}

function ExpandedPlanCard({
  plan,
  now,
  showUsed,
  onSetupAccess,
}: {
  readonly plan: TopQuotaIslandPlan;
  readonly now: number;
  readonly showUsed: boolean;
  readonly onSetupAccess: (prompt: TopQuotaIslandAccessPrompt) => void;
}) {
  const gt = useGT();
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border/65 bg-background/60 p-2.5 dark:bg-white/[0.03]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5" title={plan.email ?? undefined}>
          <ProviderInstanceIcon
            driverKind={plan.driver}
            displayName={plan.label}
            size="compact"
            iconClassName="size-4 shrink-0"
          />
          <span className="shrink-0 text-xs font-semibold text-foreground">{plan.label}</span>
          {plan.planBadge ? (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground">
              {plan.planBadge}
            </span>
          ) : null}
          {plan.email ? (
            <span className="min-w-0 truncate text-[10px] text-muted-foreground">{plan.email}</span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {plan.resetCreditsCount > 0 ? (
            <span
              className="inline-flex items-center gap-0.5 rounded-md bg-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-foreground tabular-nums"
              title={gt`Banked reset credits`}
            >
              <TicketIcon className="size-2.5" aria-hidden="true" />
              {plan.resetCreditsCount}
            </span>
          ) : null}
          {plan.environmentLabels.map((envLabel) => (
            <span
              key={envLabel}
              className="max-w-28 truncate rounded-md border border-border/60 bg-muted/50 px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground"
            >
              {envLabel}
            </span>
          ))}
        </div>
      </div>

      {plan.needsUsageAccess && plan.accessPrompt ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-2 py-1.5 text-xs">
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <LockKeyholeIcon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{gt`Usage access required`}</span>
          </span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              if (plan.accessPrompt) onSetupAccess(plan.accessPrompt);
            }}
          >
            {gt`Set up`}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {plan.allWindows.map((window) => (
            <ExpandedWindowRow
              key={`${plan.driver}:${window.id}`}
              driver={plan.driver}
              accentColor={plan.accentColor}
              window={window}
              now={now}
              showUsed={showUsed}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export const TopQuotaIsland = memo(function TopQuotaIsland({
  className,
  compactOnlySession = false,
}: {
  readonly className?: string;
  readonly compactOnlySession?: boolean;
}) {
  const gt = useGT();
  const enabled = useClientSettings((settings) => settings.topQuotaIslandEnabled);
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const fullPresentations = useAtomValue(environmentPresentations.presentationsAtom);
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const requireLocalEnvironmentForLocalOnlyDrivers = expectsPrimaryEnvironment();
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);

  const [refreshing, setRefreshing] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [setupPrompt, setSetupPrompt] = useState<TopQuotaIslandAccessPrompt | null>(null);
  const fullPresentationsRef = useRef(fullPresentations);
  fullPresentationsRef.current = fullPresentations;
  const autoRefreshTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const scheduleNextAutoRefresh = useCallback((runAutomatic: () => void) => {
    if (autoRefreshTimerRef.current !== null) {
      window.clearTimeout(autoRefreshTimerRef.current);
      autoRefreshTimerRef.current = null;
    }
    if (!mountedRef.current) return;
    const nowMs = Date.now();
    let earliest = Number.POSITIVE_INFINITY;
    for (const [environmentId, presentation] of fullPresentationsRef.current.entries()) {
      if (presentation.connection.phase !== "connected" || presentation.serverConfig === null) {
        continue;
      }
      const nextAt = nextUsageLimitsRefreshAt(environmentId);
      if (nextAt > nowMs && nextAt < earliest) earliest = nextAt;
    }
    const delay = Number.isFinite(earliest)
      ? earliest - nowMs + AUTO_REFRESH_TIMER_MARGIN_MS
      : AUTO_REFRESH_INTERVAL_MS;
    autoRefreshTimerRef.current = window.setTimeout(() => {
      autoRefreshTimerRef.current = null;
      if (document.visibilityState === "visible") {
        runAutomatic();
      } else {
        scheduleNextAutoRefresh(runAutomatic);
      }
    }, delay);
  }, []);

  const triggerRefresh = useCallback(
    async (automatic: boolean) => {
      const entries = Array.from(fullPresentationsRef.current.entries()).filter(
        ([, presentation]) =>
          presentation.connection.phase === "connected" && presentation.serverConfig !== null,
      );
      if (entries.length === 0) return;
      if (!automatic) setRefreshing(true);
      try {
        await Promise.allSettled(
          entries.map(([environmentId]) =>
            refreshUsageLimits(
              environmentId,
              () =>
                refreshProviders({
                  environmentId,
                  input: { limitsOnly: true, fresh: !automatic },
                }),
              automatic,
            ),
          ),
        );
      } finally {
        if (!automatic && mountedRef.current) setRefreshing(false);
        scheduleNextAutoRefresh(() => {
          void triggerRefresh(true);
        });
      }
    },
    [refreshProviders, scheduleNextAutoRefresh],
  );

  // Quietly align limits every 10 minutes across connected environments while visible;
  // manual Refresh always passes `fresh: true` and bypasses cooldown immediately.
  useEffect(() => {
    mountedRef.current = true;
    if (!enabled) return;
    const runAutomatic = () => {
      void triggerRefresh(true);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        runAutomatic();
      }
    };
    runAutomatic();
    scheduleNextAutoRefresh(runAutomatic);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (autoRefreshTimerRef.current !== null) {
        window.clearTimeout(autoRefreshTimerRef.current);
        autoRefreshTimerRef.current = null;
      }
    };
  }, [enabled, scheduleNextAutoRefresh, triggerRefresh]);

  const model = useMemo(
    () =>
      buildTopQuotaIslandModel({
        presentations,
        now,
        showUsed,
        localEnvironmentId,
        requireLocalEnvironmentForLocalOnlyDrivers,
      }),
    [presentations, now, showUsed, localEnvironmentId, requireLocalEnvironmentForLocalOnlyDrivers],
  );

  if (!enabled || model.plans.length === 0) return null;

  const updatedLabel = model.latestCheckedAt
    ? formatShortTimestamp(model.latestCheckedAt, timestampFormat)
    : null;

  return (
    <>
      <div
        data-top-quota-island=""
        className={cn(
          "relative flex shrink-0 items-center [-webkit-app-region:no-drag]",
          className,
        )}
      >
        <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
          <PopoverTrigger
            openOnHover
            delay={180}
            closeDelay={140}
            render={
              <button
                type="button"
                aria-label={gt`Subscription coding plan quotas`}
                className={cn(
                  "group/quota-island inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-border/75 bg-card/90 px-1.5 text-foreground shadow-xs backdrop-blur-md transition-[border-color,background-color,box-shadow] duration-150 outline-none hover:border-foreground/25 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:border-foreground/30 data-[popup-open]:bg-card dark:border-white/12 dark:bg-zinc-950/85 dark:hover:border-white/22 dark:hover:bg-zinc-900/95",
                )}
              />
            }
          >
            {model.plans.map((plan, index) => (
              <Fragment key={plan.driver}>
                {index > 0 ? (
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-px shrink-0 bg-border/70 dark:bg-white/12"
                  />
                ) : null}
                <PlanCapsuleSegment plan={plan} compactOnlySession={compactOnlySession} />
              </Fragment>
            ))}
          </PopoverTrigger>

          <PopoverPopup
            side="bottom"
            align="end"
            sideOffset={8}
            padding="none"
            className="w-[23.5rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-border/80 p-3 dark:border-white/12"
          >
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {gt`Subscription quotas`}
                  </span>
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-none font-medium text-muted-foreground">
                    {showUsed ? gt`Used` : gt`Available`}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={refreshing}
                    onClick={() => void triggerRefresh(false)}
                    aria-label={gt`Refresh subscription quotas`}
                  >
                    <RefreshIcon size="xs" refreshing={refreshing} />
                    <span>{gt`Refresh`}</span>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    render={
                      <Link
                        to="/usage"
                        onClick={() => {
                          openUsageLimitsPage();
                          setPopoverOpen(false);
                        }}
                      />
                    }
                  >
                    <span>{gt`Details`}</span>
                    <ArrowUpRightIcon className="size-3" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {model.plans.map((plan) => (
                  <ExpandedPlanCard
                    key={plan.driver}
                    plan={plan}
                    now={now}
                    showUsed={showUsed}
                    onSetupAccess={(prompt) => {
                      setPopoverOpen(false);
                      setSetupPrompt(prompt);
                    }}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                <span className="tabular-nums">
                  {updatedLabel
                    ? gt`Updated ${{ time: updatedLabel }}`
                    : gt`Live subscription limits`}
                </span>
                <button
                  type="button"
                  onClick={() => void updateClientSettings({ usageLimitsShowUsed: !showUsed })}
                  className="cursor-pointer rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showUsed ? gt`Show available` : gt`Show used`}
                </button>
              </div>
            </div>
          </PopoverPopup>
        </Popover>
      </div>

      {setupPrompt ? (
        <UsageAccessDialog
          prompts={[setupPrompt]}
          onOpenChange={(open) => {
            if (!open) setSetupPrompt(null);
          }}
        />
      ) : null}
    </>
  );
});
