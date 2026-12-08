# Agent report template

Every specialist (Iris, Forge, Ledger, Sable) ends a task with this report. Atlas uses it to consolidate, and Sentinel uses it as the starting point for an independent review. Sentinel and Atlas use their own formats, defined in their agent files.

```markdown
## <Agent> report: <task id and title>

**Status:** done | partial | blocked
**Task approved by owner:** <date / reference>  ·  **Acceptance criteria source:** <Atlas task plan reference>

### Summary
<2–4 sentences: what was done and the outcome>

### Files changed
| File | Change | Owned by me? |
|---|---|---|
| <path> | added / modified / deleted: <one line> | yes / assigned for this task |
<or "none">

### Commands run (real output only)
| Command | Exit code | Result (key lines) |
|---|---|---|
| <command> | <0/1/...> | <what it printed> |
<or "none". Never list a command that was not run.>

### Acceptance criteria
| # | Criterion | Met? | Evidence |
|---|---|---|---|
| 1 | <criterion> | yes / no / not verified | <test name, output, file:line> |

### Assumptions
- <assumption, and why it was needed>

### Limitations and not tested
- <browsers, devices, inputs, or paths not covered>

### Handoffs needed (through the coordinator)
- To <agent>: <contract or follow-up>

### Questions or decisions for the owner
- <question>

### Guardrail check
- Synthetic or non-sensitive data only: yes / no
- No authenticity or acceptance claims: yes / no
- No dependency installs, commits, pushes or deployments: yes / no
- Stayed within the assigned files: yes / no (if no, explain)
```

Rules:
- "Passed" means the agent ran the check in this task and saw it pass. Everything else is "not verified".
- Results come from real output. Never predict, paraphrase as success, or copy from an earlier run without saying so.
- Screenshots and fixtures use only synthetic images.
