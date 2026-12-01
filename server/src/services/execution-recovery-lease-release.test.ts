import { beforeEach, describe, expect, it, vi } from "vitest";

const publication = { companyId: "c", payload: {} };
const persistActivity = vi.hoisted(() => vi.fn(async () => ({ activity: null, publication: { companyId: "c", payload: {} } })));
const buildExecutionContinuation = vi.hoisted(() => vi.fn(async () => ({})));
const releaseLease = vi.hoisted(() => vi.fn(async (id: string) => ({ id })));
const proveRunProcessGone = vi.hoisted(() => vi.fn(async (): Promise<unknown> => null));
vi.mock("./activity-log.js", () => ({ persistActivity }));
vi.mock("./environments.js", () => ({ environmentService: () => ({ releaseLease }) }));
vi.mock("./run-process-owner.js", () => ({ proveRunProcessGone }));
vi.mock("./execution-continuation.js", () => ({ buildExecutionContinuation }));

import { validateExecutionReconciliation } from "./execution-recovery-resolution.js";

const COMPANY = "11111111-1111-4111-8111-111111111111";
const ISSUE = "22222222-2222-4222-8222-222222222222";
const AGENT = "33333333-3333-4333-8333-333333333333";
const RUN = "44444444-4444-4444-8444-444444444444";

// Minimal drizzle stand-in: each awaited select() consumes the next queued result.
function fakeDb(selects: unknown[][]) {
  const queue = [...selects];
  const chain = (result: () => unknown) => {
    const node: Record<string, unknown> = {};
    for (const key of ["from", "where", "limit", "for"]) node[key] = () => node;
    node.then = (resolve: (value: unknown) => unknown) => resolve(result());
    return node;
  };
  return { db: { select: () => chain(() => queue.shift() ?? []) } as never };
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

const local = { id: "lease-1", provider: "local", providerLeaseId: null };

describe("validateExecutionReconciliation open environment leases", () => {
  beforeEach(() => {
    persistActivity.mockClear();
    buildExecutionContinuation.mockClear();
    releaseLease.mockClear();
    proveRunProcessGone.mockReset();
    proveRunProcessGone.mockResolvedValue(null);
  });

  it("releases unprovable local leases through the lease service and queues the activity", async () => {
    const { db } = fakeDb([[run], [task], [], [local]]);
    const publications: unknown[] = [];
    await validateExecutionReconciliation({ ...base, db, actorId: "board-user", postCommitActivityPublications: publications as never });
    expect(releaseLease).toHaveBeenCalledWith("lease-1", "released", { cleanupStatus: "success" });
    expect(persistActivity).toHaveBeenCalledWith(db, expect.objectContaining({
      action: "issue.environment_lease_operator_released", actorId: "board-user", runId: RUN,
      details: expect.objectContaining({ leaseIds: ["lease-1"] }),
    }));
    expect(publications).toEqual([publication]);
    expect(buildExecutionContinuation).toHaveBeenCalledOnce();
  });

  it("accepts an unprovable PID space but refuses a live or ambiguous process", async () => {
    proveRunProcessGone.mockResolvedValue({ verdict: "unprovable", reason: "different_process_space" });
    await validateExecutionReconciliation({ ...base, db: fakeDb([[run], [task], [], [local]]).db, actorId: "board-user" });
    proveRunProcessGone.mockResolvedValue({ verdict: "alive", reason: "pid_alive" });
    await expect(validateExecutionReconciliation({ ...base, db: fakeDb([[run], [task], [], [local]]).db, actorId: "board-user" }))
      .rejects.toThrow(/still running/);
    proveRunProcessGone.mockResolvedValue({ verdict: "unprovable", reason: "pid_start_unreadable" });
    await expect(validateExecutionReconciliation({ ...base, db: fakeDb([[run], [task], [], [local]]).db, actorId: "board-user" }))
      .rejects.toThrow(/cannot be verified/);
  });

  it("keeps refusing without a board actor", async () => {
    await expect(validateExecutionReconciliation({ ...base, db: fakeDb([[run], [task], [], [local]]).db }))
      .rejects.toThrow(/not finished releasing/);
    expect(releaseLease).not.toHaveBeenCalled();
    expect(buildExecutionContinuation).not.toHaveBeenCalled();
  });

  it("never releases a remote lease or a local lease that names a provider resource", async () => {
    for (const lease of [{ id: "lease-2", provider: "ssh", providerLeaseId: null },
                         { id: "lease-3", provider: "local", providerLeaseId: "sandbox-9" }]) {
      await expect(validateExecutionReconciliation({ ...base, db: fakeDb([[run], [task], [], [lease]]).db, actorId: "board-user" }))
        .rejects.toThrow(/not finished releasing/);
    }
    expect(releaseLease).not.toHaveBeenCalled();
  });

  it("does nothing when no lease is open", async () => {
    await validateExecutionReconciliation({ ...base, db: fakeDb([[run], [task], [], []]).db, actorId: "board-user" });
    expect(releaseLease).not.toHaveBeenCalled();
    expect(persistActivity).not.toHaveBeenCalled();
  });
});
