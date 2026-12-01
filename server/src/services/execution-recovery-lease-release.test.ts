import { beforeEach, describe, expect, it, vi } from "vitest";

const persistActivity = vi.hoisted(() => vi.fn(async () => ({})));
const buildExecutionContinuation = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("./activity-log.js", () => ({ persistActivity }));
vi.mock("./execution-continuation.js", () => ({ buildExecutionContinuation }));

import { validateExecutionReconciliation } from "./execution-recovery-resolution.js";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const ISSUE = "22222222-2222-4222-8222-222222222222";
const AGENT = "33333333-3333-4333-8333-333333333333";
const RUN = "44444444-4444-4444-8444-444444444444";

// Minimal drizzle stand-in: each awaited select() consumes the next queued result.
function fakeDb(selects: unknown[][]) {
  const queue = [...selects];
  const updates: unknown[] = [];
  const chain = (result: () => unknown) => {
    const node: Record<string, unknown> = {};
    for (const key of ["from", "where", "limit", "for"]) node[key] = () => node;
    node.then = (resolve: (value: unknown) => unknown) => resolve(result());
    return node;
  };
  const db = {
    select: () => chain(() => queue.shift() ?? []),
    update: () => ({
      set: (values: unknown) => ({
        where: () => ({
          returning: async () => {
            updates.push(values);
            return [{ id: "lease-1" }];
          },
        }),
      }),
    }),
  };
  return { db: db as never, updates };
}

const run = {
  id: RUN, companyId: COMPANY, agentId: AGENT, status: "cancelled", runtimeMode: "legacy",
  nativeIssueId: ISSUE, contextSnapshot: { issueId: ISSUE }, resultJson: null,
  processPid: null, processGroupId: null,
};
const task = { id: ISSUE, companyId: COMPANY, status: "blocked", assigneeAgentId: AGENT, executionState: null };
const decision = {
  runId: RUN, providerStopped: true as const, actionOutcome: "not_performed" as const,
  outcomeEvidence: "No adapter output, process and scratch directory are gone.",
};
const base = { companyId: COMPANY, issueId: ISSUE, agentId: AGENT, sourceRunId: RUN, decision: decision as never };

describe("validateExecutionReconciliation open environment leases", () => {
  beforeEach(() => {
    persistActivity.mockClear();
    buildExecutionContinuation.mockClear();
  });

  it("releases unprovable local leases when the board attests the stop", async () => {
    const { db, updates } = fakeDb([[run], [task], [], [{ id: "lease-1", provider: "local" }]]);
    await validateExecutionReconciliation({ ...base, db, actorId: "board-user" });
    expect(updates).toEqual([expect.objectContaining({ status: "released", releasedAt: expect.any(Date) })]);
    expect(persistActivity).toHaveBeenCalledWith(db, expect.objectContaining({
      action: "issue.environment_lease_operator_released", actorId: "board-user", runId: RUN,
    }));
    expect(buildExecutionContinuation).toHaveBeenCalledOnce();
  });

  it("keeps refusing without a board actor", async () => {
    const { db, updates } = fakeDb([[run], [task], [], [{ id: "lease-1", provider: "local" }]]);
    await expect(validateExecutionReconciliation({ ...base, db })).rejects.toThrow(/not finished releasing/);
    expect(updates).toEqual([]);
    expect(buildExecutionContinuation).not.toHaveBeenCalled();
  });

  it("never releases a remote lease on attestation alone", async () => {
    const { db, updates } = fakeDb([[run], [task], [], [{ id: "lease-2", provider: "ssh" }]]);
    await expect(validateExecutionReconciliation({ ...base, db, actorId: "board-user" }))
      .rejects.toThrow(/not finished releasing/);
    expect(updates).toEqual([]);
  });

  it("does nothing when no lease is open", async () => {
    const { db, updates } = fakeDb([[run], [task], [], []]);
    await validateExecutionReconciliation({ ...base, db, actorId: "board-user" });
    expect(updates).toEqual([]);
    expect(persistActivity).not.toHaveBeenCalled();
  });
});
