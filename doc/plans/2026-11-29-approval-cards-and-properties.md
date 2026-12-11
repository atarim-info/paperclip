# Approval cards and task relationships

User-approved design: expanded cards for standalone approval links in task descriptions; title links within prose; persisted linked approvals under Properties. Existing approval decisions and relationships are read-only in these new surfaces.

Ownership: MarkdownApprovalLink resolves authenticated company ownership and labels; MarkdownBody owns opt-in standalone paragraph embedding; IssueApprovalsProperty owns the task relationship read and its loading/error/empty/preview states. Existing ApprovalCard owns expanded payload presentation. LiveUpdatesProvider invalidates detail and relationship caches on decisions.

Implementation: reproduce generic label, card and Properties gaps; add opt-in description rendering in both task layouts; add company-filtered relationship rows; verify live invalidation and review. Port the focused change to upstream/master for a proposal PR linked to upstream #23244. Preserve meaningful labels, code, external URLs, other-company isolation and non-embed Markdown behavior. No database/API change.
