import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, FocusIcon, PlusIcon } from "lucide-react";
import { memo } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { useUiStateStore } from "../../uiStateStore";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const ENV_DOT_CLASS_NAME = {
  attention: "bg-warning",
  failed: "bg-error",
  unread: "bg-success",
  working: "bg-info",
} as const;

const ENV_DOT_LABEL = {
  attention: msg({ context: "environment status, read after its name" })`, needs you`,
  failed: msg({ context: "environment status, read after its name" })`, failed`,
  unread: msg({ context: "environment status, read after its name" })`, done`,
  working: msg({ context: "environment status, read after its name" })`, working`,
} as const;

export function sidebarEnvironmentRowId(environmentId: EnvironmentId) {
  return `env:${environmentId}`;
}

export const SidebarEnvironmentHeader = memo(function SidebarEnvironmentHeader(props: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isPrimary: boolean;
  readonly machineKind: EnvironmentMachineKind;
  readonly providerBadges: readonly string[];
  readonly expanded: boolean;
  readonly totalThreadCount: number;
  readonly collapsedThreads: readonly EnvironmentThreadShell[];
  readonly canFocus: boolean;
  readonly canNewThread: boolean;
  readonly onToggle: (environmentId: EnvironmentId) => void;
  readonly onFocus: (environmentId: EnvironmentId) => void;
  readonly onNewThread: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const {
    environmentId,
    label,
    isPrimary,
    machineKind,
    providerBadges,
    expanded,
    totalThreadCount,
    collapsedThreads,
    canFocus,
    canNewThread,
    onToggle,
    onFocus,
    onNewThread,
  } = props;

  const localLastVisitedAtById = useUiStateStore((state) => state.threadLastVisitedAtById);
  const dot =
    !expanded && collapsedThreads.length > 0
      ? resolveSidebarFolderDot(
          collapsedThreads.map((thread) => ({
            ...thread,
            lastVisitedAt: resolveThreadLastVisitedAt(
              thread.lastVisitedAt,
              localLastVisitedAtById[
                scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
              ],
            ),
          })),
        )
      : null;

  const rowId = sidebarEnvironmentRowId(environmentId);
  const providerSummary = providerBadges.join(" · ");

  return (
    <li
      data-testid="sidebar-environment-header"
      data-environment-id={environmentId}
      className="group/env-header relative mt-2.5 list-none first:mt-0.5"
    >
      <button
        type="button"
        data-sidebar-row={rowId}
        aria-expanded={expanded}
        onClick={() => onToggle(environmentId)}
        className={cn(
          "relative flex h-8 w-full cursor-pointer items-center gap-2 rounded-(--control-radius) px-2 text-left outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          "before:absolute before:inset-y-1.5 before:start-0.5 before:w-0.5 before:rounded-full before:content-['']",
          isPrimary ? "before:bg-sky-500/65" : "before:bg-amber-500/80",
        )}
      >
        <ChevronDownIcon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-sidebar-muted-foreground transition-transform",
            !expanded && "-rotate-90",
          )}
        />
        <EnvironmentMachineIcon
          aria-hidden
          kind={machineKind}
          className={cn("size-3.5 shrink-0", isPrimary ? "text-sky-500/90" : "text-amber-500/90")}
        />
        <span
          dir={textDirection(label)}
          className="min-w-0 truncate text-xs font-semibold tracking-wide text-sidebar-foreground"
        >
          {label}
        </span>
        {providerSummary ? (
          <span
            className={cn(
              "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none",
              isPrimary
                ? "bg-sky-500/12 text-sky-600 dark:text-sky-300"
                : "bg-amber-500/14 text-amber-700 dark:text-amber-300",
            )}
          >
            {providerSummary}
          </span>
        ) : null}
        <span className="min-w-0 flex-1" />
        {dot ? (
          <span
            data-testid="sidebar-environment-status-dot"
            data-status-dot={dot}
            className={cn("size-1.5 shrink-0 rounded-full", ENV_DOT_CLASS_NAME[dot])}
          >
            <span className="sr-only">{m(ENV_DOT_LABEL[dot])}</span>
          </span>
        ) : null}
        <span
          className={cn(
            "flex min-w-0 shrink-0 justify-end text-xs tabular-nums text-sidebar-muted-foreground",
            (canFocus || canNewThread) &&
              "group-hover/env-header:invisible group-has-[[data-sidebar-action-for]:focus]/env-header:invisible",
          )}
        >
          {!expanded && totalThreadCount > 0 ? totalThreadCount : null}
        </span>
      </button>

      {canFocus || canNewThread ? (
        <span className="absolute inset-y-0 right-1 flex items-center gap-0.5 opacity-0 focus-within:opacity-100 group-hover/env-header:opacity-100 pointer-coarse:opacity-100">
          {canFocus ? (
            <SharedTooltipTrigger
              label={gt`Focus ${{ environment: label }}`}
              render={
                <Button
                  data-sidebar-action-for={rowId}
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Focus ${{ environment: label }}`}
                  onClick={() => onFocus(environmentId)}
                />
              }
            >
              <FocusIcon aria-hidden className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {canNewThread ? (
            <SharedTooltipTrigger
              label={gt`New general chat in ${{ environment: label }}`}
              render={
                <Button
                  data-sidebar-action-for={rowId}
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`New general chat in ${{ environment: label }}`}
                  onClick={() => onNewThread(environmentId)}
                />
              }
            >
              <PlusIcon aria-hidden className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
        </span>
      ) : null}
    </li>
  );
});
