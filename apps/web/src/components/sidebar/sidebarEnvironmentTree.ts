import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { hasUnseenRunFailure } from "@t3tools/client-runtime/state/thread-settled";
import { getThreadSortTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import type { SidebarProjectSortOrder } from "@t3tools/contracts/settings";

import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { resolveEnvironmentExpanded, resolveProjectExpanded } from "../../uiStateStore";
import { resolveThreadLastVisitedAt, sidebarFolderExpansionKeys } from "../Sidebar.logic";

export interface SidebarEnvironmentDescriptor {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export interface SidebarEnvironmentProviderSummaryEntry {
  readonly driverKind: string;
  readonly enabled: boolean;
}

export interface SidebarEnvironmentTreeProject {
  readonly group: SidebarProjectSnapshot;
  readonly environmentId: EnvironmentId;
  readonly isScratch: boolean;
  readonly collapsed: boolean;
  /** Visible threads inside this folder (respecting preview limit + active route thread). */
  readonly threads: readonly EnvironmentThreadShell[];
  /** Collapsed/overflow threads used for count & live status dot. */
  readonly hiddenThreads: readonly EnvironmentThreadShell[];
  /** Total non-top-shelf threads in this project folder. */
  readonly totalThreadCount: number;
  readonly canShowLess: boolean;
  /** Key set of settled threads so folder rows can render settled styling & unsettle actions. */
  readonly settledThreadKeys: ReadonlySet<string>;
}

export interface SidebarEnvironmentTreeNode {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly isPrimary: boolean;
  readonly isRemote: boolean;
  readonly machineKind: EnvironmentMachineKind;
  readonly providerBadges: readonly string[];
  readonly expanded: boolean;
  readonly projects: readonly SidebarEnvironmentTreeProject[];
  readonly totalThreadCount: number;
  readonly collapsedThreads: readonly EnvironmentThreadShell[];
  readonly scratchProject: SidebarProjectSnapshot | null;
  readonly defaultProject: SidebarProjectSnapshot | null;
}

export interface SidebarEnvironmentTreeModel {
  /** Non-null when the user focused a single environment (out of >=2 environments). */
  readonly focusEnvironmentId: EnvironmentId | null;
  /** True when only one environment is visible so projects promote to top-level depth 0. */
  readonly isSingleEnvironmentFocus: boolean;
  /** Pinned + actively working / approval-waiting / unseen-completed threads across visible environments. */
  readonly topShelfThreads: readonly EnvironmentThreadShell[];
  /** Number of top-shelf threads currently waiting to be opened after completing a run. */
  readonly unseenCompletedCount: number;
  readonly environments: readonly SidebarEnvironmentTreeNode[];
  /** All thread keys ordered top-to-bottom as rendered in the tree (for keyboard traversal). */
  readonly orderedThreads: readonly EnvironmentThreadShell[];
}

const EMPTY_THREADS: readonly EnvironmentThreadShell[] = [];
/** Default visible threads per expanded project folder before folding into "Show N more". */
export const ENVIRONMENT_TREE_PROJECT_PREVIEW_COUNT = 5;

const PROVIDER_SHORT_LABELS: Readonly<Record<string, string>> = {
  claudeAgent: "Claude",
  codex: "Codex",
  antigravity: "AGY",
  cursor: "Cursor",
  opencode: "OpenCode",
  kiro: "Kiro",
  pi: "Pi",
  muse: "Muse",
  fx: "FX",
  grok: "Grok",
};

/**
 * Derive short provider badges (e.g. ["Claude"] or ["Codex", "AGY"]) from an environment's
 * enabled provider entries so the user can tell each environment's role at a glance.
 */
export function formatEnvironmentProviderBadges(
  entries: ReadonlyMap<string, SidebarEnvironmentProviderSummaryEntry> | undefined,
): readonly string[] {
  if (!entries || entries.size === 0) return [];
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const entry of entries.values()) {
    if (!entry.enabled) continue;
    const label = PROVIDER_SHORT_LABELS[entry.driverKind] ?? entry.driverKind;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.slice(0, 3);
}

/**
 * Determine whether the sidebar is focused on a single environment out of multiple environments.
 */
export function resolveFocusEnvironmentId(
  environments: readonly SidebarEnvironmentDescriptor[],
  excludedEnvironmentIds: ReadonlySet<EnvironmentId>,
): EnvironmentId | null {
  if (environments.length <= 1 || excludedEnvironmentIds.size === 0) return null;
  const visible = environments.filter((env) => !excludedEnvironmentIds.has(env.environmentId));
  return visible.length === 1 ? (visible[0]?.environmentId ?? null) : null;
}

function resolvedLastVisitedAt(
  thread: EnvironmentThreadShell,
  localLastVisitedAtById?: Readonly<Record<string, string>>,
): string | undefined {
  return resolveThreadLastVisitedAt(
    thread.lastVisitedAt,
    localLastVisitedAtById?.[threadKeyOf(thread)],
  );
}

export function isThreadUnseenCompleted(
  thread: EnvironmentThreadShell,
  localLastVisitedAtById?: Readonly<Record<string, string>>,
): boolean {
  if (isThreadWorking(thread)) return false;
  return hasUnseenCompletion({
    ...thread,
    lastVisitedAt: resolvedLastVisitedAt(thread, localLastVisitedAtById),
  });
}

export function isThreadUnseenFailed(
  thread: EnvironmentThreadShell,
  localLastVisitedAtById?: Readonly<Record<string, string>>,
): boolean {
  if (isThreadWorking(thread)) return false;
  return hasUnseenRunFailure({
    ...thread,
    lastVisitedAt: resolvedLastVisitedAt(thread, localLastVisitedAtById),
  });
}

function isTopShelfAttentionThread(
  thread: EnvironmentThreadShell,
  localLastVisitedAtById?: Readonly<Record<string, string>>,
): boolean {
  return (
    thread.pinnedAt != null ||
    isThreadWorking(thread) ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.hasActionableProposedPlan ||
    thread.pendingSubagentRequest != null ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    isThreadUnseenFailed(thread, localLastVisitedAtById)
  );
}

/**
 * Threads that should float into the auto-hiding top Working / Attention / Completed / Pinned shelf.
 */
export function isTopShelfThread(
  thread: EnvironmentThreadShell,
  localLastVisitedAtById?: Readonly<Record<string, string>>,
): boolean {
  return (
    isTopShelfAttentionThread(thread, localLastVisitedAtById) ||
    isThreadUnseenCompleted(thread, localLastVisitedAtById)
  );
}

function threadKeyOf(thread: Pick<EnvironmentThreadShell, "environmentId" | "id">): string {
  return scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
}

function routeThreadOnly(
  threads: readonly EnvironmentThreadShell[],
  routeRowThreadKey: string | null,
): readonly EnvironmentThreadShell[] {
  if (routeRowThreadKey === null) return EMPTY_THREADS;
  const active = threads.find((thread) => threadKeyOf(thread) === routeRowThreadKey);
  return active ? [active] : EMPTY_THREADS;
}

function sortProjectThreads(
  threads: readonly EnvironmentThreadShell[],
  settledThreadKeys: ReadonlySet<string>,
  sortOrder: SidebarProjectSortOrder,
): readonly EnvironmentThreadShell[] {
  if (threads.length < 2) return threads;
  const threadSortOrder = sortOrder === "created_at" ? "created_at" : "updated_at";
  return [...threads].sort((left, right) => {
    const leftSettled = settledThreadKeys.has(threadKeyOf(left)) ? 1 : 0;
    const rightSettled = settledThreadKeys.has(threadKeyOf(right)) ? 1 : 0;
    if (leftSettled !== rightSettled) return leftSettled - rightSettled;
    const leftTs = getThreadSortTimestamp(left, threadSortOrder);
    const rightTs = getThreadSortTimestamp(right, threadSortOrder);
    if (rightTs !== leftTs) return rightTs - leftTs;
    return left.id.localeCompare(right.id);
  });
}

export interface BuildEnvironmentTreeModelInput {
  readonly environments: readonly SidebarEnvironmentDescriptor[];
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly providerEntriesByEnvironment: ReadonlyMap<
    string,
    ReadonlyMap<string, SidebarEnvironmentProviderSummaryEntry>
  >;
  /** Per-environment physical project snapshots (unmerged across environments). */
  readonly perEnvironmentProjects: readonly SidebarProjectSnapshot[];
  /** Optional explicit project scope filter keys (from Scope Menu). */
  readonly scopedProjectKeys: ReadonlySet<string> | null;
  readonly pinnedThreads: readonly EnvironmentThreadShell[];
  readonly activeThreads: readonly EnvironmentThreadShell[];
  readonly workingThreads: readonly EnvironmentThreadShell[];
  readonly settledThreads: readonly EnvironmentThreadShell[];
  readonly settledThreadKeys: ReadonlySet<string>;
  readonly environmentExpandedById: Readonly<Record<string, boolean>>;
  readonly projectExpandedById: Readonly<Record<string, boolean>>;
  readonly threadLastVisitedAtById?: Readonly<Record<string, string>>;
  readonly showAllFolderKeys: ReadonlySet<string>;
  readonly routeRowThreadKey: string | null;
  readonly projectSortOrder: SidebarProjectSortOrder;
}

export function buildEnvironmentTreeModel(
  input: BuildEnvironmentTreeModelInput,
): SidebarEnvironmentTreeModel {
  const {
    environments,
    excludedEnvironmentIds,
    primaryEnvironmentId,
    environmentMachineById,
    providerEntriesByEnvironment,
    perEnvironmentProjects,
    scopedProjectKeys,
    pinnedThreads,
    activeThreads,
    workingThreads,
    settledThreads,
    settledThreadKeys,
    environmentExpandedById,
    projectExpandedById,
    threadLastVisitedAtById,
    showAllFolderKeys,
    routeRowThreadKey,
    projectSortOrder,
  } = input;

  const focusEnvironmentId = resolveFocusEnvironmentId(environments, excludedEnvironmentIds);
  const visibleEnvironments = environments.filter(
    (env) => !excludedEnvironmentIds.has(env.environmentId),
  );
  const isSingleEnvironmentFocus = focusEnvironmentId !== null || visibleEnvironments.length === 1;

  // 1. Build top dynamic shelf: Working -> Attention -> Unread Completed -> Pinned (deduplicated).
  const topShelfThreads: EnvironmentThreadShell[] = [];
  const topShelfKeys = new Set<string>();
  const addTopShelf = (thread: EnvironmentThreadShell) => {
    const key = threadKeyOf(thread);
    if (topShelfKeys.has(key)) return;
    topShelfKeys.add(key);
    topShelfThreads.push(thread);
  };
  for (const thread of workingThreads) addTopShelf(thread);
  const unseenCompleted: EnvironmentThreadShell[] = [];
  for (const thread of activeThreads) {
    if (isTopShelfAttentionThread(thread, threadLastVisitedAtById)) {
      addTopShelf(thread);
    } else if (isThreadUnseenCompleted(thread, threadLastVisitedAtById)) {
      unseenCompleted.push(thread);
    }
  }
  unseenCompleted.sort((left, right) => {
    const leftMs = Date.parse(left.latestRun?.completedAt ?? "") || 0;
    const rightMs = Date.parse(right.latestRun?.completedAt ?? "") || 0;
    if (rightMs !== leftMs) return rightMs - leftMs;
    return left.id.localeCompare(right.id);
  });
  for (const thread of unseenCompleted) addTopShelf(thread);
  for (const thread of pinnedThreads) addTopShelf(thread);

  let unseenCompletedCount = 0;
  for (const thread of topShelfThreads) {
    if (isThreadUnseenCompleted(thread, threadLastVisitedAtById)) {
      unseenCompletedCount += 1;
    }
  }

  // 2. Collect all remaining non-archived, non-snoozed threads (active + settled) bucketed by env:project.
  const threadsByProjectRef = new Map<string, EnvironmentThreadShell[]>();
  const seenTreeKeys = new Set<string>(topShelfKeys);
  const addToProjectBucket = (thread: EnvironmentThreadShell) => {
    const key = threadKeyOf(thread);
    if (seenTreeKeys.has(key)) return;
    seenTreeKeys.add(key);
    const refKey = `${thread.environmentId}:${thread.projectId}`;
    const bucket = threadsByProjectRef.get(refKey);
    if (bucket) bucket.push(thread);
    else threadsByProjectRef.set(refKey, [thread]);
  };
  for (const thread of activeThreads) addToProjectBucket(thread);
  for (const thread of settledThreads) addToProjectBucket(thread);

  // 3. Group physical projects strictly under their own environment (never cross-environment).
  const projectsByEnv = new Map<EnvironmentId, SidebarProjectSnapshot[]>();
  for (const project of perEnvironmentProjects) {
    if (excludedEnvironmentIds.has(project.environmentId)) continue;
    if (scopedProjectKeys !== null) {
      const matchesScope = project.memberProjectRefs.some((ref) =>
        scopedProjectKeys.has(`${ref.environmentId}:${ref.projectId}`),
      );
      if (!matchesScope) continue;
    }
    const list = projectsByEnv.get(project.environmentId);
    if (list) list.push(project);
    else projectsByEnv.set(project.environmentId, [project]);
  }

  // Order environments: keep remote Claude / secondary or primary stable without jumping.
  // Primary environment stays in its natural order from `environments`.
  const envNodes: SidebarEnvironmentTreeNode[] = [];
  const orderedThreads: EnvironmentThreadShell[] = [...topShelfThreads];

  for (const env of visibleEnvironments) {
    const rawEnvProjects = projectsByEnv.get(env.environmentId) ?? [];
    // Split non-archived regular projects, scratch ("General Chats") project, and archived projects with threads.
    const regularProjects: SidebarProjectSnapshot[] = [];
    const scratchProjects: SidebarProjectSnapshot[] = [];
    const archivedWithThreads: SidebarProjectSnapshot[] = [];

    for (const group of rawEnvProjects) {
      const refThreads: EnvironmentThreadShell[] = [];
      for (const ref of group.memberProjectRefs) {
        const list = threadsByProjectRef.get(`${ref.environmentId}:${ref.projectId}`);
        if (list) refThreads.push(...list);
      }
      if (group.archived) {
        if (refThreads.length > 0) archivedWithThreads.push(group);
        continue;
      }
      if (group.isScratch) {
        scratchProjects.push(group);
      } else {
        regularProjects.push(group);
      }
    }

    const orderedGroups = [...regularProjects, ...scratchProjects, ...archivedWithThreads];
    const expanded = isSingleEnvironmentFocus
      ? true
      : resolveEnvironmentExpanded(environmentExpandedById, env.environmentId);

    const treeProjects: SidebarEnvironmentTreeProject[] = [];
    let envTotalThreads = 0;
    const envCollapsedThreads: EnvironmentThreadShell[] = [];

    for (const group of orderedGroups) {
      const bucketed: EnvironmentThreadShell[] = [];
      for (const ref of group.memberProjectRefs) {
        const list = threadsByProjectRef.get(`${ref.environmentId}:${ref.projectId}`);
        if (list) bucketed.push(...list);
      }
      const sorted = sortProjectThreads(bucketed, settledThreadKeys, projectSortOrder);
      envTotalThreads += sorted.length;
      envCollapsedThreads.push(...sorted);

      const collapsed = !resolveProjectExpanded(
        projectExpandedById,
        sidebarFolderExpansionKeys(group),
      );
      const showAll = !collapsed && showAllFolderKeys.has(group.projectKey);
      const previewCount = collapsed ? 0 : ENVIRONMENT_TREE_PROJECT_PREVIEW_COUNT;
      const tail = sorted.slice(previewCount);
      const hidden = tail.filter((thread) => threadKeyOf(thread) !== routeRowThreadKey);
      const listsAll = showAll || hidden.length === 0;
      const visible = listsAll
        ? sorted
        : [...sorted.slice(0, previewCount), ...routeThreadOnly(tail, routeRowThreadKey)];

      treeProjects.push({
        group,
        environmentId: env.environmentId,
        isScratch: group.isScratch === true,
        collapsed,
        threads: visible,
        hiddenThreads: listsAll ? EMPTY_THREADS : hidden,
        totalThreadCount: sorted.length,
        canShowLess: showAll && hidden.length > 0,
        settledThreadKeys,
      });

      if (expanded) {
        orderedThreads.push(...visible);
      }
    }

    const isPrimary = primaryEnvironmentId !== null && env.environmentId === primaryEnvironmentId;
    const machineKind = environmentMachineById.get(env.environmentId) ?? "server";
    const providerBadges = formatEnvironmentProviderBadges(
      providerEntriesByEnvironment.get(env.environmentId),
    );
    const scratchProject = scratchProjects[0] ?? null;
    const defaultProject = scratchProject ?? regularProjects[0] ?? null;

    envNodes.push({
      environmentId: env.environmentId,
      label: env.label,
      isPrimary,
      isRemote: !isPrimary,
      machineKind,
      providerBadges,
      expanded,
      projects: treeProjects,
      totalThreadCount: envTotalThreads,
      collapsedThreads: envCollapsedThreads,
      scratchProject,
      defaultProject,
    });
  }

  return {
    focusEnvironmentId,
    isSingleEnvironmentFocus,
    topShelfThreads,
    unseenCompletedCount,
    environments: envNodes,
    orderedThreads,
  };
}
