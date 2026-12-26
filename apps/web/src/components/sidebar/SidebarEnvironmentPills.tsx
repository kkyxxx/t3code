import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { LayersIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { SidebarEnvironmentDescriptor } from "./sidebarEnvironmentTree";

export const SidebarEnvironmentPills = memo(function SidebarEnvironmentPills(props: {
  readonly environments: readonly SidebarEnvironmentDescriptor[];
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly machineByEnvironmentId: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly threadCountByEnvironmentId: ReadonlyMap<EnvironmentId, number>;
  readonly onChangeEnvironmentFilter: (excludedIds: ReadonlySet<EnvironmentId>) => void;
}) {
  const gt = useGT();
  const {
    environments,
    excludedEnvironmentIds,
    primaryEnvironmentId,
    machineByEnvironmentId,
    threadCountByEnvironmentId,
    onChangeEnvironmentFilter,
  } = props;

  if (environments.length <= 1) return null;

  const visibleEnvironments = environments.filter(
    (env) => !excludedEnvironmentIds.has(env.environmentId),
  );
  const allSelected = visibleEnvironments.length === environments.length;
  const focusedEnvId =
    visibleEnvironments.length === 1 ? visibleEnvironments[0]!.environmentId : null;

  const selectAll = () => {
    onChangeEnvironmentFilter(new Set());
  };

  const focusEnvironment = (targetId: EnvironmentId) => {
    if (focusedEnvId === targetId) {
      selectAll();
      return;
    }
    onChangeEnvironmentFilter(
      new Set(
        environments
          .filter((env) => env.environmentId !== targetId)
          .map((env) => env.environmentId),
      ),
    );
  };

  return (
    <div
      role="tablist"
      aria-label={gt`Switch environment`}
      data-testid="sidebar-environment-pills"
      className="mt-1.5 flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button
        type="button"
        role="tab"
        aria-selected={allSelected}
        data-testid="sidebar-env-pill-all"
        onClick={selectAll}
        className={cn(
          "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          allSelected
            ? "border-primary/35 bg-primary/14 text-sidebar-foreground"
            : "border-transparent bg-sidebar-row-hover/60 text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        )}
      >
        <LayersIcon aria-hidden className="size-3 shrink-0" />
        <span>{gt({ context: "environment switcher all option" })`All`}</span>
      </button>

      {environments.map((env) => {
        const isPrimary =
          primaryEnvironmentId !== null && env.environmentId === primaryEnvironmentId;
        const isFocused = focusedEnvId === env.environmentId;
        const isExcluded = excludedEnvironmentIds.has(env.environmentId);
        const count = threadCountByEnvironmentId.get(env.environmentId) ?? 0;
        const machineKind = machineByEnvironmentId.get(env.environmentId) ?? "server";

        return (
          <SharedTooltipTrigger
            key={env.environmentId}
            label={
              isFocused
                ? gt`Showing only ${{ environment: env.label }}. Click to show all environments.`
                : gt`Focus ${{ environment: env.label }}`
            }
            side="bottom"
            render={
              <button
                type="button"
                role="tab"
                aria-selected={isFocused}
                data-testid={`sidebar-env-pill-${env.environmentId}`}
                onClick={() => focusEnvironment(env.environmentId)}
                className={cn(
                  "inline-flex h-6 max-w-36 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  isFocused
                    ? isPrimary
                      ? "border-sky-500/40 bg-sky-500/15 text-sidebar-foreground"
                      : "border-amber-500/45 bg-amber-500/15 text-sidebar-foreground"
                    : isExcluded
                      ? "border-transparent bg-transparent text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                      : "border-transparent bg-sidebar-row-hover/60 text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                )}
              />
            }
          >
            <span
              aria-hidden
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                isPrimary ? "bg-sky-500/80" : "bg-amber-500/85",
              )}
            />
            <EnvironmentMachineIcon
              aria-hidden
              kind={machineKind}
              className="size-3 shrink-0 opacity-80"
            />
            <span dir="auto" className="min-w-0 truncate">
              {env.label}
            </span>
            {count > 0 ? (
              <span className="shrink-0 text-[10px] tabular-nums opacity-70">{count}</span>
            ) : null}
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
});
