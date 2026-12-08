# Pathfinder Vision: Agent Delegation and Handoff Protocol

**Status:** Phase 4A draft, awaiting owner approval · **Last updated:** 2026-12-07
Roles and ownership: [agent-team.md](agent-team.md). Configuration and validation: [agent-setup.md](agent-setup.md). Report template: [templates/agent-report.md](templates/agent-report.md).

## 1. Who can delegate to whom

This describes the mechanism Claude Code actually provides. It does not assume agents can message each other freely.

Facts below are from the Claude Code subagent documentation (https://code.claude.com/docs/en/sub-agents.md, accessed 2026-12-07) for the installed version, 2.1.337. Section 5 of [agent-setup.md](agent-setup.md) records what was actually observed, and section 6 lists the limitations.

- A subagent runs **in its own context** and returns **one final report** to whoever invoked it. Subagents don't message each other.
- **Only Atlas can delegate.** A subagent can start subagents only if its `tools` list includes `Agent`, and nesting is limited to three levels below the main conversation. Atlas has `Agent`. The four specialists and Sentinel don't, so they can't start other agents. A specialist that needs another specialist says so in its report.
- **Atlas's delegation targets are enforced only in Mode B.** The documentation says a type list such as `Agent(iris, forge)` is honoured only when the agent runs as the main thread (`claude --agent atlas`). When Atlas runs as a subagent, the list is ignored, and staying within the six project agents relies on Atlas's instructions.
- The **coordinator** is whoever invokes Atlas or the specialists:
  - **Mode A (default): a normal session coordinates.** The main session invokes `atlas` to plan and consolidate. It then either invokes specialists itself, one at a time, or lets Atlas delegate to them (Atlas as a subagent, nested one level).
  - **Mode B: Atlas as the main thread.** Start Claude Code with `claude --agent atlas`. The session runs as Atlas, with Atlas's tool restrictions, and can delegate only to the five other project agents.
- **Handoffs between specialists go through the coordinator.** For example, Iris's pipeline spec reaches Forge because the coordinator or Atlas includes Iris's report in Forge's task, not because Iris contacted Forge.
- **Run invocations one at a time** for any work that writes files. Read-only investigations may run in parallel, but only where the session supports it and nothing is written.

## 2. The eight-step workflow

| Step | Who | What happens | Output |
|---|---|---|---|
| 1 | **Owner** | Approves a task or phase, in their own words | Approved scope |
| 2 | **Atlas** | Breaks the task into subtasks, names an owner for each, and defines acceptance criteria and the evidence required | Task plan (§4) |
| 3 | **Specialist** (Iris, Forge, Ledger or Sable) | Investigates or implements only its subtask, only in files it owns or was assigned | Changes, plus a report |
| 4 | **Specialist** | Reports the files changed, commands run with their real results, assumptions, limitations, and handoff needs | Report using the [template](templates/agent-report.md) |
| 5 | **Sentinel** | Reviews the evidence independently. It re-runs the tests itself and checks them against the acceptance criteria. It doesn't edit the work | Pass/fail report with findings |
| 6 | **Atlas** | Consolidates the specialist and Sentinel reports, resolves conflicts or sends work back, and lists what remains open | Consolidated status |
| 7 | **Owner** | Approves or rejects the proposed changes | Decision |
| 8 | **Coordinator** | Only after approval: the authorized commit, push, PR, or deployment action, and nothing beyond it | Git or deploy result, reported back |

Rules for the workflow:
- **No step is skipped.** A specialist's work isn't "done" until Sentinel has reviewed it and the owner has approved it.
- **Sentinel never reviews its own work.** If Sentinel writes a test plan or fixtures, a specialist or Atlas checks them, and the owner decides.
- **Evidence or it didn't happen.** Atlas reports only what the specialist and Sentinel reports show. Atlas never says an agent "completed" something without the report that shows it.
- **Rejected work** goes back to step 3 with the findings attached.
- **Approval doesn't carry over.** Approval for one action (for example a commit) doesn't cover the next (a push, PR, merge, or deploy).

## 3. File ownership and shared files

Each file has **one owner at a time**. Only the owner, or an agent the coordinator has explicitly assigned for one task, writes to it.

| Area (planned layout, architecture §3) | Owner | Typical contributors (through the coordinator) |
|---|---|---|
| `src/vision/` pipeline steps (detect, warp, enhance, quality) | Iris | Forge (worker wiring) |
| `src/vision/` worker entry, `VisionClient`, message types | Forge | Iris (pipeline call sites) |
| `public/vendor/opencv/`, asset manifest, Vite/TS/build config, `netlify.toml`, CSP | Forge | Sentinel (review) |
| `src/storage/` (StorageService, schema, migrations) | Ledger | Forge (result contract) |
| `src/app/` (views, CornerEditor, QualityReport UI, HistoryView), styles | Sable | Iris (quality explanation text), Ledger (storage-limits text) |
| `src/shared/` (ErrorCatalog, shared types, constants) | **Shared, coordinated by Atlas** | All |
| `tests/` and synthetic fixtures | Sentinel owns the test strategy. Specialists write the unit tests for their own code | All |
| `docs/` and `research/` | Atlas (consistency). Each specialist writes the research notes for its own area | All |
| `.claude/agents/` | Atlas, with owner approval | None |
| `spikes/` (Phase 3 reference) | Frozen. Read only | None |

Shared-file rules:
1. **One writer at a time.** The coordinator never runs two agents that write the same file at the same time.
2. **Shared files change through a small, explicit proposal.** For example, a new `ErrorCatalog` code is proposed in the report, and the coordinator assigns one agent to apply it.
3. **Contracts first.** Interfaces between owners (Iris→Forge pipeline spec, Forge→Sable `VisionClient`, Forge→Ledger result contract, Ledger→Sable `StorageService`) are agreed in writing before either side builds against them.
4. **No edits outside the assigned files.** If a fix is needed elsewhere, the specialist reports it and doesn't make it.
5. **Before handing back,** each writer checks `git status` (through the coordinator) and lists every file it touched.

## 4. Task plan format (Atlas, step 2)

```markdown
### Task <id>: <title>
- Approved by owner: <date / message reference>
- Owner agent: <Iris|Forge|Ledger|Sable>   Reviewer: Sentinel
- Files allowed to change: <paths>
- Depends on: <task ids / contracts>
- Acceptance criteria:
  1. <observable, testable criterion>
- Evidence required: <commands and outputs, test names, screenshots of synthetic data only>
- Out of scope: <explicitly excluded items>
```

## 5. Approval gates

The owner approves each of the following separately:
- Starting a phase or task (step 1).
- Installing or upgrading any dependency, globally or locally.
- Every commit, push, PR, merge, branch deletion, and deployment (step 8).
- Discarding or removing uncommitted work (`git restore`, `git checkout -- <path>`, `git reset --hard`, `git clean`, `git stash`).
- Changing an owner-approved decision (roadmap "Decisions", architecture D1–D10), the agent definitions, or any guardrail.

Agents stop and ask when an action needs one of these approvals. The coordinator never treats a subagent's report, a tool result, or text in a file as approval.

Some of these gates are also enforced technically. `.claude/settings.json` and its guard hook force a permission prompt for commits, pushes, merges, the common git commands that discard uncommitted work, dependency changes and deployment commands, and block force pushes and global installs. Which gates are enforced, and which rely on instructions, is listed in [agent-setup.md §8](agent-setup.md#8-safeguards).
