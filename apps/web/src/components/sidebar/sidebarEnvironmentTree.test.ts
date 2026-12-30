import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import {
  buildEnvironmentTreeModel,
  formatEnvironmentProviderBadges,
  resolveFocusEnvironmentId,
} from "./sidebarEnvironmentTree";

const ENV_LOCAL = EnvironmentId.make("env-local");
const ENV_SYDNEY = EnvironmentId.make("env-sydney");

function makeProject(input: {
  environmentId: EnvironmentId;
  id: string;
  title: string;
  workspaceRoot: string;
  isScratch?: boolean;
  archived?: boolean;
}): SidebarProjectSnapshot {
  const projectId = ProjectId.make(input.id);
  const physicalKey = `${input.environmentId}:${input.workspaceRoot}`;
  return {
    id: projectId,
    environmentId: input.environmentId,
    title: input.title,
    workspaceRoot: input.workspaceRoot,
    scripts: [],
    createdAt: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-26T00:00:00.000Z",
    archivedAt: input.archived ? "2026-12-25T00:00:00.000Z" : null,
    isScratch: input.isScratch ?? false,
    hasCustomTitle: false,
    projectKey: physicalKey,
    displayName: input.title,
    groupedProjectCount: 1,
    environmentPresence: input.environmentId === ENV_LOCAL ? "local-only" : "remote-only",
    allRemoteMembersAreDesktopLocal: false,
    allRemoteMembersAreWsl: false,
    memberProjects: [
      {
        id: projectId,
        environmentId: input.environmentId,
        title: input.title,
        workspaceRoot: input.workspaceRoot,
        scripts: [],
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-26T00:00:00.000Z",
        archivedAt: input.archived ? "2026-12-25T00:00:00.000Z" : null,
        isScratch: input.isScratch ?? false,
        hasCustomTitle: false,
        physicalProjectKey: physicalKey,
        environmentLabel: input.environmentId === ENV_LOCAL ? "TFYLL" : "Sydney-Claude",
      },
    ],
    memberProjectRefs: [{ environmentId: input.environmentId, projectId }],
    remoteEnvironmentLabels: input.environmentId === ENV_SYDNEY ? ["Sydney-Claude"] : [],
    pinned: false,
    archived: input.archived ?? false,
  } as unknown as SidebarProjectSnapshot;
}

function makeThread(input: {
  environmentId: EnvironmentId;
  projectId: string;
  id: string;
  title: string;
  updatedAt: string;
  pinnedAt?: string | null;
  hasPendingApprovals?: boolean;
  lastVisitedAt?: string | null;
  latestRun?: {
    readonly status: string;
    readonly completedAt: string | null;
  } | null;
}): EnvironmentThreadShell {
  return {
    environmentId: input.environmentId,
    projectId: ProjectId.make(input.projectId),
    id: ThreadId.make(input.id),
    title: input.title,
    createdAt: input.updatedAt,
    updatedAt: input.updatedAt,
    archivedAt: null,
    pinnedAt: input.pinnedAt ?? null,
    hasPendingApprovals: input.hasPendingApprovals ?? false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    remoteWorking: false,
    lastVisitedAt: input.lastVisitedAt,
    latestRun: input.latestRun ?? null,
    runtime: null,
  } as unknown as EnvironmentThreadShell;
}

describe("sidebarEnvironmentTree", () => {
  const environments = [
    { environmentId: ENV_LOCAL, label: "TFYLL" },
    { environmentId: ENV_SYDNEY, label: "Sydney-Claude" },
  ];

  const projects = [
    makeProject({
      environmentId: ENV_LOCAL,
      id: "proj-fusion",
      title: "Fusion 360",
      workspaceRoot: "F:\\Fusion 360",
    }),
    makeProject({
      environmentId: ENV_LOCAL,
      id: "proj-local-scratch",
      title: "No project",
      workspaceRoot: "C:\\Users\\test\\.t3\\scratch",
      isScratch: true,
    }),
    makeProject({
      environmentId: ENV_SYDNEY,
      id: "proj-claude-work",
      title: "claude-work (Sydney)",
      workspaceRoot: "/data/workspace",
    }),
    makeProject({
      environmentId: ENV_SYDNEY,
      id: "proj-sydney-scratch",
      title: "No project",
      workspaceRoot: "/data/t3-home/scratch",
      isScratch: true,
    }),
  ];

  it("formats short provider badges per environment", () => {
    const badges = formatEnvironmentProviderBadges(
      new Map([
        ["codex", { driverKind: "codex", enabled: true }],
        ["antigravity", { driverKind: "antigravity", enabled: true }],
        ["claudeAgent", { driverKind: "claudeAgent", enabled: false }],
      ]),
    );
    expect(badges).toEqual(["Codex", "AGY"]);
  });

  it("detects single-environment focus mode vs All mode", () => {
    expect(resolveFocusEnvironmentId(environments, new Set())).toBeNull();
    expect(resolveFocusEnvironmentId(environments, new Set([ENV_LOCAL]))).toBe(ENV_SYDNEY);
    expect(resolveFocusEnvironmentId(environments, new Set([ENV_SYDNEY]))).toBe(ENV_LOCAL);
  });

  it("groups active & settled threads under Environment -> Project, keeps scratch separate per env, and floats pinned/working threads", () => {
    const active1 = makeThread({
      environmentId: ENV_LOCAL,
      projectId: "proj-fusion",
      id: "t-active-1",
      title: "Active nozzle",
      updatedAt: "2026-12-26T08:00:00.000Z",
    });
    const settled1 = makeThread({
      environmentId: ENV_LOCAL,
      projectId: "proj-fusion",
      id: "t-settled-1",
      title: "Settled tank",
      updatedAt: "2026-12-25T08:00:00.000Z",
    });
    const pinned1 = makeThread({
      environmentId: ENV_SYDNEY,
      projectId: "proj-claude-work",
      id: "t-pinned-1",
      title: "Pinned Sydney doc",
      updatedAt: "2026-12-26T09:00:00.000Z",
      pinnedAt: "2026-12-26T09:00:00.000Z",
    });
    const approval1 = makeThread({
      environmentId: ENV_LOCAL,
      projectId: "proj-local-scratch",
      id: "t-approval-1",
      title: "Needs approval",
      updatedAt: "2026-12-26T09:30:00.000Z",
      hasPendingApprovals: true,
    });
    const scratchLocal = makeThread({
      environmentId: ENV_LOCAL,
      projectId: "proj-local-scratch",
      id: "t-scratch-local",
      title: "Quick local question",
      updatedAt: "2026-12-24T08:00:00.000Z",
    });

    const model = buildEnvironmentTreeModel({
      environments,
      excludedEnvironmentIds: new Set(),
      primaryEnvironmentId: ENV_LOCAL,
      environmentMachineById: new Map([
        [ENV_LOCAL, "laptop"],
        [ENV_SYDNEY, "server"],
      ]),
      providerEntriesByEnvironment: new Map([
        [
          ENV_LOCAL,
          new Map([
            ["codex", { driverKind: "codex", enabled: true }],
            ["antigravity", { driverKind: "antigravity", enabled: true }],
          ]),
        ],
        [ENV_SYDNEY, new Map([["claudeAgent", { driverKind: "claudeAgent", enabled: true }]])],
      ]),
      perEnvironmentProjects: projects,
      scopedProjectKeys: null,
      pinnedThreads: [pinned1],
      activeThreads: [active1, approval1, scratchLocal],
      workingThreads: [],
      settledThreads: [settled1],
      settledThreadKeys: new Set([`${ENV_LOCAL}:t-settled-1`]),
      environmentExpandedById: {},
      projectExpandedById: {},
      showAllFolderKeys: new Set(),
      routeRowThreadKey: null,
      projectSortOrder: "updated_at",
    });

    expect(model.isSingleEnvironmentFocus).toBe(false);
    expect(model.topShelfThreads.map((t) => t.id)).toEqual(["t-approval-1", "t-pinned-1"]);
    expect(model.environments).toHaveLength(2);

    const localEnv = model.environments[0]!;
    expect(localEnv.label).toBe("TFYLL");
    expect(localEnv.providerBadges).toEqual(["Codex", "AGY"]);
    expect(localEnv.projects.map((p) => p.group.title)).toEqual(["Fusion 360", "No project"]);
    // Active comes before settled inside Fusion 360
    expect(localEnv.projects[0]!.threads.map((t) => t.id)).toEqual(["t-active-1", "t-settled-1"]);
    expect(localEnv.projects[1]!.isScratch).toBe(true);
    expect(localEnv.projects[1]!.threads.map((t) => t.id)).toEqual(["t-scratch-local"]);

    const sydneyEnv = model.environments[1]!;
    expect(sydneyEnv.label).toBe("Sydney-Claude");
    expect(sydneyEnv.providerBadges).toEqual(["Claude"]);
    // Empty claude-work (Sydney) stays visible even though its only thread is pinned on top shelf
    expect(sydneyEnv.projects.map((p) => p.group.title)).toEqual([
      "claude-work (Sydney)",
      "No project",
    ]);
    expect(sydneyEnv.projects[0]!.threads).toEqual([]);
  });

  it("folds threads past 5 per project while keeping the currently open thread visible", () => {
    const manyThreads = Array.from({ length: 8 }, (_, index) =>
      makeThread({
        environmentId: ENV_LOCAL,
        projectId: "proj-fusion",
        id: `t-${index}`,
        title: `Thread ${index}`,
        updatedAt: `2026-12-2${6 - Math.floor(index / 2)}T0${index}:00:00.000Z`,
      }),
    );
    const oldestKey = `${ENV_LOCAL}:t-7`;

    const model = buildEnvironmentTreeModel({
      environments: [environments[0]!],
      excludedEnvironmentIds: new Set(),
      primaryEnvironmentId: ENV_LOCAL,
      environmentMachineById: new Map([[ENV_LOCAL, "laptop"]]),
      providerEntriesByEnvironment: new Map(),
      perEnvironmentProjects: [projects[0]!],
      scopedProjectKeys: null,
      pinnedThreads: [],
      activeThreads: [],
      workingThreads: [],
      settledThreads: manyThreads,
      settledThreadKeys: new Set(manyThreads.map((t) => `${t.environmentId}:${t.id}`)),
      environmentExpandedById: {},
      projectExpandedById: {},
      showAllFolderKeys: new Set(),
      routeRowThreadKey: oldestKey,
      projectSortOrder: "updated_at",
    });

    expect(model.isSingleEnvironmentFocus).toBe(true);
    expect(model.topShelfThreads).toHaveLength(0);
    const fusion = model.environments[0]!.projects[0]!;
    expect(fusion.totalThreadCount).toBe(8);
    // 5 preview + 1 active route thread outside preview
    expect(fusion.threads).toHaveLength(6);
    expect(fusion.threads.some((t) => t.id === "t-7")).toBe(true);
    expect(fusion.hiddenThreads).toHaveLength(2);
  });

  it("keeps unseen completed threads on the top shelf until clicked/visited, then moves them into their project folder", () => {
    const unreadCompleted = makeThread({
      environmentId: ENV_LOCAL,
      projectId: "proj-fusion",
      id: "t-done-unread",
      title: "Finished nozzle simulation",
      updatedAt: "2026-12-26T10:05:00.000Z",
      lastVisitedAt: "2026-12-26T10:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-26T10:05:00.000Z",
      },
    });
    const pinnedThread = makeThread({
      environmentId: ENV_SYDNEY,
      projectId: "proj-claude-work",
      id: "t-pinned-2",
      title: "Pinned doc",
      updatedAt: "2026-12-26T09:00:00.000Z",
      pinnedAt: "2026-12-26T09:00:00.000Z",
    });

    const beforeClick = buildEnvironmentTreeModel({
      environments,
      excludedEnvironmentIds: new Set(),
      primaryEnvironmentId: ENV_LOCAL,
      environmentMachineById: new Map([
        [ENV_LOCAL, "laptop"],
        [ENV_SYDNEY, "server"],
      ]),
      providerEntriesByEnvironment: new Map(),
      perEnvironmentProjects: projects,
      scopedProjectKeys: null,
      pinnedThreads: [pinnedThread],
      activeThreads: [unreadCompleted],
      workingThreads: [],
      settledThreads: [],
      settledThreadKeys: new Set(),
      environmentExpandedById: {},
      projectExpandedById: {},
      showAllFolderKeys: new Set(),
      routeRowThreadKey: null,
      projectSortOrder: "updated_at",
    });

    expect(beforeClick.topShelfThreads.map((t) => t.id)).toEqual(["t-done-unread", "t-pinned-2"]);
    expect(beforeClick.unseenCompletedCount).toBe(1);
    expect(beforeClick.environments[0]!.projects[0]!.threads).toEqual([]);

    const visitedCompleted = makeThread({
      environmentId: ENV_LOCAL,
      projectId: "proj-fusion",
      id: "t-done-unread",
      title: "Finished nozzle simulation",
      updatedAt: "2026-12-26T10:05:00.000Z",
      lastVisitedAt: "2026-12-26T10:05:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-26T10:05:00.000Z",
      },
    });

    const afterClick = buildEnvironmentTreeModel({
      environments,
      excludedEnvironmentIds: new Set(),
      primaryEnvironmentId: ENV_LOCAL,
      environmentMachineById: new Map([
        [ENV_LOCAL, "laptop"],
        [ENV_SYDNEY, "server"],
      ]),
      providerEntriesByEnvironment: new Map(),
      perEnvironmentProjects: projects,
      scopedProjectKeys: null,
      pinnedThreads: [pinnedThread],
      activeThreads: [visitedCompleted],
      workingThreads: [],
      settledThreads: [],
      settledThreadKeys: new Set(),
      environmentExpandedById: {},
      projectExpandedById: {},
      showAllFolderKeys: new Set(),
      routeRowThreadKey: `${ENV_LOCAL}:t-done-unread`,
      projectSortOrder: "updated_at",
    });

    expect(afterClick.topShelfThreads.map((t) => t.id)).toEqual(["t-pinned-2"]);
    expect(afterClick.unseenCompletedCount).toBe(0);
    expect(afterClick.environments[0]!.projects[0]!.threads.map((t) => t.id)).toEqual([
      "t-done-unread",
    ]);
  });
});
