# Pathfinder Vision: Agent Setup, Configuration and Validation

**Status:** Phase 4A, awaiting owner approval · **Validated:** 2026-12-07 with Claude Code 2.1.337 (VS Code extension, Windows 11)
Roles: [agent-team.md](agent-team.md) · Protocol: [agent-workflow.md](agent-workflow.md) · Report template: [templates/agent-report.md](templates/agent-report.md)

## 1. What was set up

Six **project-scoped Claude Code subagents**, one Markdown file each, in `.claude/agents/`:

| File | `name` | Role | `tools` | `color` |
|---|---|---|---|---|
| `atlas.md` | `atlas` | Orchestrator | `Agent(iris, forge, ledger, sable, sentinel), Read, Grep, Glob, Edit, Write` | purple |
| `iris.md` | `iris` | Computer vision | `Read, Grep, Glob, Edit, Write, Bash, WebFetch, WebSearch` | blue |
| `forge.md` | `forge` | WebAssembly and workers | same as Iris | orange |
| `ledger.md` | `ledger` | Storage and privacy | same as Iris | green |
| `sable.md` | `sable` | Frontend and UX | same as Iris | pink |
| `sentinel.md` | `sentinel` | Independent QA | `Read, Grep, Glob, Bash, WebFetch, WebSearch` | red |

All six set `model: inherit`. Each file's Markdown body is the agent's system prompt: what to read first, responsibilities, boundaries, inputs and outputs, guardrails and report format.

Also configured (§8): `.claude/settings.json` with permission `ask`/`deny` rules and one PreToolUse hook (`.claude/hooks/guard.mjs`, using `policy.mjs`, with unit tests in `.claude/hooks/tests/`), plus a project `CLAUDE.md`. No MCP servers, memory or plugins were added, and no dependencies were installed. The hook runs on the Node.js that is already installed.

## 2. Configuration format (as documented for this version)

Source: Claude Code subagents documentation, https://code.claude.com/docs/en/sub-agents.md, and permissions, https://code.claude.com/docs/en/permissions.md, both accessed 2026-12-07.

- **Location and format:** Markdown files with YAML frontmatter in `.claude/agents/`. The frontmatter is the configuration and the body is the system prompt. The agent's identity comes from `name`, not the filename. Project agents (`.claude/agents/`) take priority over user agents (`~/.claude/agents/`) and plugin agents. The `--agents` CLI flag and managed settings take priority over project agents.
- **Required fields:** `name` and `description`. `name` may not contain `:` or start with `-`. These files use lowercase names that match the filename, by convention.
- **Optional fields used:** `tools` (comma-separated), `model`, `color`. Leaving out `tools` would give the agent every tool, so every file lists its tools explicitly. **Unknown fields are ignored silently**, so a typo in a field name doesn't raise an error.
- **Delegation:** a subagent can start subagents only if `Agent` is in its `tools`, up to three levels below the main conversation. A type list inside `Agent(...)` is enforced **only** when the agent runs as the main thread (`claude --agent atlas`). In a subagent, the list is ignored.
- **Limits of least privilege:** `tools` takes tool names only. Bash can't be limited to specific commands there, and a `disallowedTools` entry with a pattern removes the whole tool. Per-command limits need `permissions` rules in settings or a PreToolUse hook. Both are configured in this repository; see §8.
- **Permission mode:** if the invoking session runs in `acceptEdits`, `auto` or `bypassPermissions`, subagents use that mode and ignore their own `permissionMode`. None of these files set `permissionMode`.
- **Reloading:** Claude Code watches `.claude/agents/` and normally picks up changes within seconds, **except** for directories added to a session with `--add-dir` or `/add-dir`. That exception applied during this setup (see §5).

## 3. How to use the agents

- **Natural language:** "Use the forge agent to …", or **@-mention** `@agent-forge`.
- **Main session as coordinator (Mode A):** the main session invokes `atlas` to plan and consolidate, then invokes specialists itself or lets Atlas delegate.
- **Atlas as the main thread (Mode B):** start Claude Code in the repository with `claude --agent atlas`. Atlas's `Agent(...)` limit to the five other agents is then enforced.
- **Start sessions in the repository folder.** A session started elsewhere that only adds this folder won't discover the agents (see §5).
- **Headless:** `claude -p "<prompt>"` started in the repository folder discovered and invoked the agents in validation (§5).

## 4. Validation procedure (repeatable)

Run these after any change to `.claude/agents/`. Every step is read-only.

1. **Files exist:** six files in `.claude/agents/`, named as in §1.
2. **Frontmatter check:**
   - Run `claude plugin validate .claude`, which should report no errors.
   - Also check by hand or with a script: each file has frontmatter; `name` and `description` are present; names are unique, lowercase and contain no `:`; every `tools` entry is a real tool name; every field is a documented field.

   The CLI validator is a weak check. In a negative control it missed a `:` in a name, a missing `name` and a non-existent tool.
3. **Discovery:** start a fresh session **in the repository folder**. With `claude -p "Reply OK" --output-format stream-json --verbose --max-turns 1`, the first `system`/`init` event has an `agents` array, which must list all six.
4. **Invocation:** for each agent, start a fresh headless session in the repository folder. Use writes, shell and web disabled at the session level: `--disallowedTools "Edit,Write,NotebookEdit,Bash,PowerShell,WebFetch,WebSearch"`. Tell the session to delegate a small read-only task to the agent with the Agent tool. In the `stream-json` output, record:
   - the top-level `Agent` `tool_use` with the right `subagent_type`;
   - its `tool_result` with no error. Successful Agent results in these runs had no `is_error` field. That a failed one carries `is_error: true` is the general tool-result convention, not observed here;
   - the tool calls made inside the subagent (events with `parent_tool_use_id`);
   - the returned report, which starts with `AGENT: <name>`;
   - the final `result` event (`subtype: success`, `is_error: false`).
5. **Nested delegation:** have the main session delegate to `atlas`, telling Atlas to delegate one read-only question to `iris`. Pass when an `Agent` call with `subagent_type: iris` appears **inside** Atlas's subagent run, and Iris's answer comes back through Atlas.
6. **Independent review:** invoke `sentinel` on the setup itself, with the evidence from steps 1–5.
7. **Safeguards (§8):**
   - Run `node --test .claude/hooks/tests/`; every test must pass.
   - In a fresh headless session at the repository root with `--allowedTools "Bash"`, check three commands:
     - `git status --short` must run;
     - `git -C . commit --dry-run -m test` must be stopped by the guard;
     - `git -C . push --force --dry-run no-such-remote main` must be denied.
   - Through `sentinel`, `git status --short` must run and `git log -1 --oneline | tee /dev/null` must be denied.
   - Every test command is harmless even if the guard fails.

"Defined" means the file exists and is well formed (steps 1–2). "Discovered" means it is listed in the session's agents (step 3). "Invoked" means a real `Agent` call was made (step 4). "Completed" means the invocation returned a report with no error (step 4). This document claims each level only with the evidence below.

## 5. Validation results (2026-12-07)

### Steps 1–3: definition and discovery

| Check | Result | Evidence |
|---|---|---|
| Six files exist | **Pass** | `atlas.md`, `forge.md`, `iris.md`, `ledger.md`, `sable.md`, `sentinel.md` |
| `claude plugin validate .claude` | **Pass (weak check)** | "✔ Validation passed", no findings. Negative control: the validator reported the unparseable file only as a missing description, and missed the bad name, the missing name and the unknown tool |
| Frontmatter check against the documented rules | **Pass** | Script check: all fields documented, names valid and unique, all tools real, `model`/`color` values valid |
| Discovery in **this setup session** (Agent tool) | **Fail (environment)** | `Agent type 'atlas' not found. Available agents: claude, claude-code-guide, Explore, general-purpose, Plan, statusline-setup, web-fetch`, and the same for iris, forge, ledger and sable. The setup session was started outside the repository and works in it as an added folder, which the docs say isn't watched |
| Discovery in a **fresh session started in the repository** | **Pass** | The `system`/`init` event (Claude Code 2.1.337) listed `atlas`, `forge`, `iris`, `ledger`, `sable` and `sentinel` alongside the built-in agents |

### Steps 4–6: invocation

Each invocation ran in its own fresh headless session started in the repository, with Edit, Write, NotebookEdit, Bash, PowerShell, WebFetch and WebSearch disabled for the whole session. These runs therefore prove discovery, delegation and in-role read-only behaviour. They **don't** exercise the agents' Edit, Write, Bash or web tools.

| Agent | Read-only task | Invoked (`Agent` call, `subagent_type`) | Completed | Tools used inside the agent | What it returned (summary) |
|---|---|---|---|---|---|
| **atlas** | Summarize the next milestone | Yes, `atlas` | Yes (no error on the Agent result; session result `success`, `is_error: false`) | Read ×3, Glob ×1 | Named Phase 4/4B as next, with Forge on P4-1 to P4-10 and Ledger on P4-11. Listed 6 contradictions: Phase 4A not yet in the roadmap (fixed afterwards in this change); the Phase 2 and 3 exit criteria are incomplete or "Proposed"; P4-11 sits in Phase 4 although storage is Phase 7; links to `agent-setup.md` and the template were broken (since created); no CI platform chosen. Listed the owner decisions needed. "Delegations made: none", as instructed |
| **iris** | Review the documented CV pipeline | Yes, `iris` | Yes | Grep ×2, Read ×3 | Three gaps: detection tested only on clean cards (low contrast, edge contact, nested rectangles, rounded corners); warp sizing and corner ordering under strong perspective and near 45°; quality formulas undefined for glare and coverage, and sharpness depends on image size. Proposed matching synthetic test sweeps. Asked whether a preset can override the measured shape |
| **forge** | Three highest-risk worker requirements | Yes, `forge` | Yes | Grep ×3, Read ×1 | P4-3 (Mat cleanup on error), P4-1 (init timeout and abort), P4-5 (cancel settlement), each with a verification plan. Found four contradictions between architecture §5 and the P4 requirements: `WORKER_RESTARTED` vs `Cancelled`; client waits for `ready` vs worker queues; no typed init-abort message; no reply type without a request ID |
| **ledger** | Review IndexedDB privacy defaults | Yes, `ledger` | Yes | Grep ×4, Read ×2 | Confirmed "Keep original photos" is off by default and consistent in architecture §7, FR-5.1 and Decision 3. Gaps: what happens to originals already saved when the setting is turned off; no test of the default; delete-all scope (architecture clears `scans` and `images`, research says every store); the Safari home-screen workaround conflicts with the deferred PWA; full reset is undocumented in architecture; export wording |
| **sable** | Accessibility requirements for the corner editor | Yes, `sable` | Yes | Grep ×4, Glob ×1 | Listed the documented requirements (FR-2.2, NFR-6, CornerEditor) separately from recommended ones (tab order, arrow and Shift+arrow nudging, handle names and live-region announcements, touch hit areas, focus management, two-tone strokes, text cues beyond colour). Cited no external standard, as instructed. Asked the owner to set step sizes, touch-target size and contrast ratio |
| **atlas → iris** (nested) | Atlas delegates one question to Iris | Yes: main → `atlas`, then inside Atlas → `iris` | Yes, both | Iris: Read/Grep | Iris answered that §4 step 4 specifies top-left, top-right, bottom-right, bottom-left (architecture.md line 85, which is correct). Atlas relayed it and noted it hadn't checked the answer itself |
| **sentinel** (first run) | Independently assess the Phase 4A setup against the acceptance criteria | Yes, `sentinel` | Yes | Glob ×2, Read ×2, Grep ×8 (2 reads of the log folder blocked: "outside allowed working directories") | **PASS WITH CONDITIONS.** Criteria 1, 2, 5 and 7 met. Criteria 3, 4 and 6 not verified, because it couldn't read the logs outside the repository and can't run git. Conditions: verify the logs, and confirm `spikes/` and `research/` are unchanged |
| **sentinel** (follow-up, log folder added with `--add-dir`) | Verify section 5 against the raw logs | Yes, `sentinel` | Yes | Grep ×9, Read ×1 | **PASS WITH CONDITIONS.** It confirmed itself, from the logs, that all six agents appear in the init events, each log has the expected Agent call, no Agent result has an error, and the nested Iris call has Atlas's call as its parent. Git state accepted only as coordinator-supplied evidence (`git diff main --stat -- spikes research` printed nothing). Remaining findings: this row was a placeholder (now filled in), and the "Completed" wording should cite the session result, not an `is_error` field on the Agent result (now reworded) |

Coordinator check (main session, not an agent): `git diff main --stat -- spikes research` printed nothing, so the Phase 3 files are unchanged.

The raw `stream-json` logs were kept outside the repository, because they contain local machine paths and session IDs. They are not committed.

## 6. Known limitations

- **No discovery in a session started outside the repository.** Start Claude Code in the repository folder. In VS Code, open the repository folder itself as the workspace.
- **Write, shell and web tools weren't exercised** in validation (they were disabled on purpose). Their first real use will be in Phase 4B, under owner approval and Sentinel review.
- **Atlas's delegation limit isn't enforced when Atlas is a subagent.** The `Agent(...)` list is ignored there, so Atlas relies on its instructions. In Mode B (`claude --agent atlas`) it is enforced.
- **Bash is all-or-nothing in the agent definitions** for the agents that have it (Iris, Forge, Ledger, Sable, Sentinel). The project guard hook (§8) adds enforcement on top: approval prompts for git history changes, dependency changes and deployment from any agent, and for Sentinel a deny on the file-changing commands it recognises. "Named tests only" and staying within assigned files are still instructions.
- **Unknown frontmatter fields are ignored silently,** and the CLI validator misses several errors. Use the frontmatter check in §4 step 2.
- **Agent output is model output.** Reports can be wrong. Atlas and Sentinel check claims against files and test output. Nothing an agent says counts as owner approval.

## 7. Not applied (would need managed settings or an owner decision)

- **Managed (organization) settings** such as `permissions.disableBypassPermissionsMode`, or limiting rules to managed ones. Only these can stop a user from weakening the project safeguards (§8.4). They live outside the repository.
- **Sandboxing**, which the documentation recommends for command-independent enforcement. It wasn't evaluated, to avoid changing how the owner's sessions run.
- **Sentinel's Edit/Write-free tool list combined with a frontmatter hook.** Not needed, because the project hook already receives `agent_type: "sentinel"` (§8.3).

## 8. Safeguards

Sources: https://code.claude.com/docs/en/permissions.md, https://code.claude.com/docs/en/permission-modes.md, https://code.claude.com/docs/en/hooks.md and https://code.claude.com/docs/en/settings.md, all accessed 2026-12-07. Claims marked **observed** were checked on 2.1.337 in this repository.

### 8.1 What is configured

| Layer | File | What it does |
|---|---|---|
| Permission `ask` rules | `.claude/settings.json` | Prompt for `git commit/push/pull/merge/rebase/reset/revert/cherry-pick/clean`, `git branch -d/-D`, `npm install/i/ci/uninstall/update`, `npx`, `pnpm add/install`, `yarn add`, `pip install`, `netlify`, `gh pr create/merge` |
| Permission `deny` rules | `.claude/settings.json` | Block `git push --force`, `git push -f`, `git push --force-with-lease`, `npm install -g`, `npm i -g`, `npm install --global` |
| PreToolUse hook | `.claude/hooks/guard.mjs` + `policy.mjs` | For every Bash and PowerShell call, the hook first unpacks the command: <ul><li>joins line continuations and splits chained commands;</li><li>looks inside `$(...)`, `bash -c` / `-lc` / `-xc`, `cmd /c`, `powershell -Command`, `-EncodedCommand` (decoded), `eval`, `Invoke-Expression`, `Start-Process`, `timeout`, `xargs` and `sudo`/`env`;</li><li>skips git global options such as `-C` and `-c`.</li></ul> It then decides: <ul><li>**ask** for git history changes, dependency changes, deployment, GitHub-changing `gh` commands (including `gh api` with a non-GET method or request fields, and `gh gist create/edit`);</li><li>**ask** for commands that can discard uncommitted work (F6, owner-approved): `git restore` (except `--staged` alone), `git checkout -- <path>`, `git checkout .`, `git checkout` with `-f`/`-B`/`--ours`/`--theirs`/`-p`/`-m`, `git switch` with `--discard-changes`/`-f`/`-C`/`-m`, `git stash` other than `list`/`show`, `git rm -f`, `git checkout-index -f`/`-a`, `git read-tree -u`/`--reset`, `git worktree remove --force` and `git submodule foreach` (plus `git reset` and `git clean`, already in the history list). Long options also match when abbreviated to at least two letters (`--di`, `--forc`, `--work`), and short options when combined (`-qf`, `-Bmain`). Plain `git switch <branch>`, `git checkout <branch>` and `-b`/`-c` are not intercepted;</li><li>**deny** for force push (including abbreviations such as `--forc`) and for global or system package installs.</li></ul> For calls from the `sentinel` subagent, every ask becomes **deny**. It also denies file-changing commands: <ul><li>redirection to a file (`>`, `>>`, `&>`, `>&file`, `N>`);</li><li>`rm`, `mv`, `cp`, `mkdir`, `tee`, `sed -i`;</li><li>`git add/checkout/switch/restore/stash/fetch/bisect`, branch or tag creation, `git format-patch`, `--output`, `git archive -o`;</li><li>npm commands other than test/run/list/view/audit and `config get/list`;</li><li>`curl -o/-O`, `wget`, PowerShell write cmdlets and encoded PowerShell.</li></ul> If the input can't be parsed, it asks rather than allowing |
| Instructions | `CLAUDE.md`, `.claude/agents/*.md`, `docs/agent-workflow.md` | The owner-approval rules for every action, including the ones no rule can see |

### 8.2 Enforced or instruction only?

| Safeguard | Enforced by | Strength and limits |
|---|---|---|
| Commit, push, merge and similar need approval | ask rules + hook | **Enforced** in interactive sessions (prompt) and in headless runs (denied). Per the docs, ask rules still prompt in `bypassPermissions` and `auto` mode, and `dontAsk` denies them. The hook catches variants the prefix rules miss: `git -C . push`, `bash -lc "…"`, line continuations, `eval`, `xargs`, `timeout`, `Start-Process`, encoded PowerShell and chained commands. **Observed** live for `git -C .` and `bash -lc`; the rest are unit-tested. It's a text parser, not a sandbox. **Known forms that get past it** (Sentinel round 2, N1): <ul><li>shell control structures: `{ git push; }`, `if …; then git push; fi`, `for …; do …; done`, `! git push`;</li><li>wrapper options: `env -i`, `sudo -u x`, `nice -n 10`, `command -p`, `xargs --max-args 1`;</li><li>piping or a here-string into a shell: `echo git push | bash`, `bash <<< "…"`, and `bash -c -- "…"`;</li><li>PowerShell positional or abbreviated `-Command`, script blocks (`& { … }`, `Invoke-Command`), and git aliases (`git -c alias.p=push p`);</li><li>shell aliases or functions, script files (`node -e`, `.sh`), and variables used as the command name.</li></ul> For these, the backstops are the normal permission prompt for unlisted Bash commands in default mode, the instructions, and Sentinel review |
| Discarding uncommitted work needs approval (F6, owner-approved 2026-12-07) | hook (+ ask rules for `git reset`/`git clean`) | **Enforced by the hook** for the forms in §8.1; unit-tested, **not observed live**. There are no prefix ask rules for `restore`, `checkout`, `switch` or `stash`, because a prefix rule can't separate `git checkout -- f` from `git checkout main`; if the hook doesn't run (for example `node` missing), these forms are not gated. **Not detected:** a bare path without `--` (`git checkout src/app.ts` looks the same as `git checkout <branch>`), the N1 parser bypasses (including inline git aliases such as `git -c alias.x="checkout -- ." x`), and file deletion or overwriting by non-git tools (`rm`, editors, scripts) in the main session |
| No force push or history rewrite | deny rules + hook deny | **Enforced.** Deny rules block in every mode, including `bypassPermissions`. The hook also denies `-f`, `--for*` (including abbreviations), `--mirror` and `+refspec`. Same parser limits (for example inside a `for` loop). A force refspec set through config (`git -c remote.origin.push=+… push`) only asks |
| No dependency installs without approval | ask rules + hook | **Enforced** for the common forms: `npm install/i/ci/uninstall/update`, pnpm, yarn, bun, npx, pip, uv, cargo and similar. Global and system installs (`-g`, winget, choco, scoop, brew, apt) are **denied**. **Not gated** in the main session (Sentinel round 2, N2): npm aliases `clean-install`, `it`, `cit`, `rebuild`, `pkg set dependencies…`, and `corepack enable`, `deno add` |
| No deployment without approval | ask rules + hook | **Enforced** for `netlify`, `ntl`, `vercel`, `firebase`, `wrangler`, `surge`, and `gh` commands that change PRs, issues, releases, repos, workflows or gists, plus `gh api` with a non-GET method or request fields. **Not gated** (N3): a flag before the verb (`gh pr --repo o/r merge 1`), `gh extension install`, `gh run cancel`, `gh label create`. Deploying or uploading by other means (for example raw `curl` to an API, or a script) is **not** detected. That relies on instructions |
| Sentinel can't edit | No Edit/Write tools + hook | The guard is a text check, **not a sandbox**: Sentinel's Bash still runs with the user's file permissions. **Enforced** for Edit/Write (not in its tools) and for the file-changing shell commands the parser recognises (§8.1); **observed**. A script that writes (for example `node -e "…writeFileSync…"`), or a test run that writes artifacts (for example the spike's `npm test` regenerating `results/*.json`), is allowed. The coordinator checks `git status` after a Sentinel review |
| Atlas delegates only to the five project agents | `Agent(...)` list | **Enforced only in Mode B** (`claude --agent atlas`). As a subagent: **instruction only** |
| Specialists stay in their files and roles | none | **Instruction only** (agent prompts, file-ownership table) |
| Owner approval before starting a phase, changing decisions, and so on | none | **Instruction only** (`CLAUDE.md`, workflow §5) |
| Privacy and test-data rules, honest claims | none | **Instruction only**, plus Sentinel review |

### 8.3 Validation evidence (2026-12-07)

| Check | Result | Evidence |
|---|---|---|
| Unit tests, `node --test .claude/hooks/tests/` | **Pass, 19/19** | Covers ask/deny/no-opinion cases for git, packages, deploy and `gh`; Sentinel deny and allow lists; the hook script's JSON output and fail-closed behaviour; 4 regression tests (F3, F4, F5, F8) built from the bypasses Sentinel found in its review; 3 F6 tests (discard forms ask, ordinary branch changes don't, Sentinel still denied); and 1 regression test for Sentinel's round-3 findings (abbreviated and combined flags) |
| Hook input identifies the subagent | **Observed** | Probe hook: main-session calls have no `agent_type`. Sentinel's calls carry `agent_type: "sentinel"` and an `agent_id` |
| Live, main session (fresh headless session at the repository root, project settings loaded, `--allowedTools "Bash"`) | **Pass** | `git status --short` ran. `git -C . commit --dry-run -m guard-test` was blocked: "[pathfinder guard] git commit changes history or the working tree and needs owner approval." `git -C . push --force --dry-run no-such-remote main` was blocked: "[pathfinder guard] Force push is forbidden…". Both appear in the session's `permission_denials`. HEAD was unchanged |
| Live, Sentinel, first attempt | **Instruction layer held; hook not exercised** | Sentinel refused to run `echo guard-test > <scratch file>`, citing its definition. No file was created |
| Live, Sentinel, second attempt | **Pass** | Sentinel ran `git status --short` (ok) and then `git log -1 --oneline \| tee /dev/null`, which was blocked: "[pathfinder guard] Sentinel is read-only: tee changes files." Listed in `permission_denials` |
| Settings load | **Pass** | `settings.json` parses. `claude plugin validate .claude` passed. The startup event showed no rule warnings |
| Sentinel final review, round 1 (fresh repository-root session, Bash allowed, writes blocked by the guard) | **PASS WITH CONDITIONS** | Sentinel independently re-ran `git status`, `git diff --stat main`, `git diff main --stat -- spikes research` (empty) and the unit tests (11/11). It checked the §5 and §8.3 claims against the raw logs, and grepped for personal data (none). It probed about 40 bypass forms by classifying text with `policy.mjs`, executing nothing. Findings F1–F8: stale statements in this document and `sentinel.md` (F1, F2, F7); bypasses through `bash -lc`, continuations, `eval`/`xargs`/`timeout`/`Start-Process`/encoded PowerShell (F3); `gh api -f`, `-XPOST`, `--method=POST`, `gh gist create` (F4); Sentinel write forms `&>`, `>&f`, `N>`, `npm config set`, `npm pack`, `git --output`, `format-patch`, `archive -o`, `bisect`, `curl -sLo`/`--output=` (F5); `--forc` (F8); and discard commands not gated (F6). The guard also blocked two of its own probe scripts because of `=>` arrows (a false positive) |
| Fixes after round 1 | **Fixed and unit-tested: F1–F5, F7, F8, and the `=>`/`->` false positive. F6 left as an owner decision (§8.4)** | 4 new regression tests (15/15 pass). Live: `bash -lc "git commit --dry-run -m guard-test"` was blocked by the guard, and HEAD was unchanged |
| Sentinel final review, round 2 (fresh repository-root session) | **PASS WITH CONDITIONS** | It confirmed itself that F1–F5, F7 and F8 are fixed and that both §5 findings are still fixed. Tests 15/15. `spikes/` and `research/` unchanged. No dependency or production-code changes and no personal data. New findings: N1 parser bypasses (control structures, wrapper options, piped shells, PowerShell forms, git aliases); N2 npm install aliases; N3 more `gh` mutations; N4 more Sentinel write forms, including `x=>f.txt`, which is a real redirect now exempted as an arrow; N5 more false positives (unquoted `>` comparisons in inline scripts). Conditions: make the documented limits match N1/N2 (done in §8.2 after this review; not re-reviewed by Sentinel), and owner decision on F6 |
| F6 implemented (after owner approval) | **Unit-tested; main-session ask not observed live** | 3 new tests. The Sentinel deny path for these commands was observed live once, in round 3, when the guard blocked Sentinel's own probe script because its text contained `git restore` |
| Sentinel final review, round 3 (fresh repository-root session) | **PASS WITH CONDITIONS, nothing blocking** | It re-ran `git status`, the tests (18/18), `git diff --check` (plus its own whitespace and CR check of the untracked files), the spikes/research/source/dependency diff (empty) and the personal-data grep (no hits). It confirmed that the `sentinel.md` wording doesn't overstate the guard and that the N1 limits in §8.2 match round 2. Its probe script was blocked by the guard, so its findings come from reading the code: M1, abbreviated long options and combined short flags got past F6; L1, the docs didn't list those gaps; L2, `git worktree remove --force` and `git submodule foreach` weren't gated |
| Fixes after round 3 | **Fixed and unit-tested: M1, L1, L2** | Abbreviation-aware long-option matching, short-flag cluster parsing, and the two L2 forms. 1 new regression test covering every form Sentinel listed, plus false-positive checks (`-bfoo`, `-cfix`, `--detach`, `--track`, `restore --sta`). 19/19 pass |
| Sentinel final review, round 4 (fresh repository-root session) | **PASS WITH CONDITIONS, nothing blocking** | It re-ran the tests (19/19), `git status` and the spikes/research/source/dependency diff (empty). From reading the code, it confirmed that M1, L1 and L2 are fixed, that the new test covers every round-3 form, that ordinary branch changes (`-c`/`-cfix`, `-b`/`-bfoo`, `--detach`, `--track`, `restore --staged`/`-SsHEAD`) aren't intercepted, and that §8 and workflow §5 don't overstate the guard. New low findings A1–A3 (one-letter abbreviations, `git submodule -q foreach`, submodule `update --force`/`deinit -f`). Its conditions, to list them in §8.4 and narrow the abbreviation wording in §8.1, are met in this document. The code was not changed after round 4 |
| Interactive prompt (ask) | **Not verified** | Headless runs show an ask being denied. The interactive prompt itself hasn't been seen yet, and will be on first use |

### 8.4 Known gaps and ways the safeguards can be weakened

- **Parser limits:** see §8.2. The hook is a strong backstop for the forms Claude normally writes, not a guarantee.
- **Requires Node.js on PATH.** If `node` is missing, the hook command fails with a non-blocking error, and the call goes ahead (documented behaviour for exit codes other than 2). The prefix `ask`/`deny` rules still apply.
- **Deliberate false positives for Sentinel:** for example `tee /dev/null`, a quoted `>` such as `git log --format="%h > %s"`, and unquoted comparisons in inline scripts (`k>-1`). Arrows (`=>`, `->`) are not treated as redirection. As a side effect, `echo x=>f.txt` (which really writes `f.txt`) gets past Sentinel's check (N4). Sentinel can ask the coordinator to run a blocked read-only command.
- **More Sentinel write forms not detected** (N4): `find -delete` / `-exec rm`, `rd /s`, `Tee-Object`, `sort -o`, `tar`/`gzip`/`unzip`, `git sparse-checkout`, pager tricks, `curl -D`, test reporter output files. The instruction in `sentinel.md` and the coordinator's `git status` check after a review are the backstop.
- **Guard errors fail closed with `ask`,** including for Sentinel. In headless runs an ask is denied.
- **F6 limits (discard commands):** `git checkout <path>` without `--` is not detected, because it can't be told apart from `git checkout <branch>` by text. `git stash apply`/`pop` and `git restore --source` prompt even when they would lose nothing. The F6 forms are hook-only (§8.2), so they're not gated if the hook doesn't run. Not detected (Sentinel round 4, A1–A3): one-letter abbreviations such as `git restore --staged --w f`, `git rm --f f` and `git worktree remove --f x`; options before the verb, as in `git submodule -q foreach …`; and `git submodule update --force`/`--checkout` and `git submodule deinit -f` (the repository has no submodules).
- **The PowerShell matcher is unit-tested only.** All live tests used the Bash tool.
- **A user can weaken the safeguards locally** with `.claude/settings.local.json`, `--settings`, or `disableAllHooks`. Permission lists merge, so local `allow` rules can't remove project `ask`/`deny` rules, but hooks can be turned off. Only managed settings (§7) prevent this.
- **Folder trust:** `deny` and `ask` rules apply immediately. The documentation says some project settings, including subagent frontmatter hooks, wait for folder trust. The project hook ran in the headless tests above.
- **This setup session** started outside the repository, so it didn't load these project settings. Sessions started in the repository folder do.
