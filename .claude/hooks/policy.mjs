// Pathfinder Vision command policy for the PreToolUse guard hook (guard.mjs).
// Pure functions, no dependencies, so they can be unit-tested (tests/policy.test.mjs).
//
// decide(command, { agentType }) returns { decision: 'deny' | 'ask' | null, reason }.
//   'ask'  -> Claude Code shows a permission prompt (owner approval). In headless runs an ask is denied.
//   'deny' -> blocked in every permission mode.
//   null   -> no opinion; the normal permission rules apply.
// For the sentinel subagent, every 'ask' becomes 'deny', and file-writing commands are denied too.
//
// This is a best-effort parser of shell text, not a sandbox. See docs/agent-setup.md section 8.

const SEPARATORS = /&&|\|\||\|&|;|\||&(?!>)|\n|\r|\$\(|`|\(|\)/;

// Split a command line into simple-command segments (also descends into $(...), backticks, ( )).
export function segments(command) {
  return String(command).replace(/\\\r?\n/g, ' ').replace(/`\r?\n/g, ' ').split(SEPARATORS).map((s) => s.trim()).filter(Boolean);
}

// Minimal shell-word tokenizer honouring single and double quotes.
export function tokenize(segment) {
  const out = []; let cur = ''; let q = null; let has = false;
  for (const ch of segment) {
    if (q) { if (ch === q) q = null; else cur += ch; continue; }
    if (ch === '"' || ch === "'") { q = ch; has = true; continue; }
    if (/\s/.test(ch)) { if (has || cur) { out.push(cur); cur = ''; has = false; } continue; }
    cur += ch; has = true;
  }
  if (has || cur) out.push(cur);
  return out;
}

const WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'nohup', 'time', 'nice', 'builtin', '&', 'call', 'start']);
const EVALS = new Set(['eval', 'invoke-expression', 'iex']);
const XARGS_VALUE_OPTS = new Set(['-I', '-i', '-n', '-P', '-L', '-l', '-d', '-E', '-s', '-a']);

function prog(token) {
  return token.replace(/\\/g, '/').split('/').pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');
}

// Return [{ program, args }] for every simple command. Unwraps env assignments, wrappers (sudo, env, timeout,
// xargs, ...), eval / Invoke-Expression, Start-Process, `bash -lc "..."`, `cmd /c ...`, `pwsh -Command ...`
// and `pwsh -EncodedCommand <base64>`.
export function commands(command, depth = 0) {
  const result = [];
  if (depth > 4) return result;
  for (const seg of segments(command)) {
    let t = tokenize(seg);
    for (;;) {
      while (t.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]) || WRAPPERS.has(prog(t[0])))) t = t.slice(1);
      if (t.length && prog(t[0]) === 'timeout') {
        t = t.slice(1);
        while (t.length && t[0].startsWith('-')) t = /^(-s|-k|--signal|--kill-after)$/.test(t[0]) ? t.slice(2) : t.slice(1);
        t = t.slice(1); // duration
        continue;
      }
      if (t.length && prog(t[0]) === 'xargs') {
        t = t.slice(1);
        while (t.length && t[0].startsWith('-')) t = XARGS_VALUE_OPTS.has(t[0]) ? t.slice(2) : t.slice(1);
        continue;
      }
      break;
    }
    if (!t.length) continue;
    const p = prog(t[0]); const rest = t.slice(1);
    if (EVALS.has(p)) {
      const body = rest.filter((a) => !/^-command$/i.test(a)).join(' ');
      result.push(...commands(body, depth + 1));
      continue;
    }
    if (p === 'start-process' || p === 'saps') {
      let file = null; const argv = [];
      for (let i = 0; i < rest.length; i++) {
        if (/^-(filepath|f)$/i.test(rest[i])) { file = rest[++i]; continue; }
        if (/^-(argumentlist|args)$/i.test(rest[i])) { argv.push(...String(rest[++i] ?? '').split(/[\s,]+/).filter(Boolean)); continue; }
        if (rest[i].startsWith('-')) { i++; continue; }
        if (!file) file = rest[i]; else argv.push(rest[i]);
      }
      if (file) result.push(...commands([file, ...argv].join(' '), depth + 1));
      continue;
    }
    if (p === 'bash' || p === 'sh' || p === 'zsh' || p === 'dash') {
      const i = rest.findIndex((a) => /^-[a-z]*c[a-z]*$/i.test(a));
      if (i > -1 && rest[i + 1] !== undefined) { result.push(...commands(rest.slice(i + 1).join(' '), depth + 1)); continue; }
    }
    if (p === 'cmd') {
      const i = rest.findIndex((a) => /^\/[ck]$/i.test(a));
      if (i > -1) { result.push(...commands(rest.slice(i + 1).join(' '), depth + 1)); continue; }
    }
    if (p === 'powershell' || p === 'pwsh') {
      const e = rest.findIndex((a) => /^-(e|ec|enc|encodedcommand)$/i.test(a));
      if (e > -1 && rest[e + 1]) {
        let decoded = '';
        try { decoded = Buffer.from(rest[e + 1], 'base64').toString('utf16le'); } catch { decoded = ''; }
        result.push({ program: 'powershell-encoded', args: [] });
        result.push(...commands(decoded, depth + 1));
        continue;
      }
      const i = rest.findIndex((a) => /^-(c|command)$/i.test(a));
      if (i > -1) { result.push(...commands(rest.slice(i + 1).join(' '), depth + 1)); continue; }
    }
    result.push({ program: p, args: rest });
  }
  return result;
}

// ---------- git ----------
const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--exec-path']);
export function gitSub(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) { if (GIT_VALUE_OPTS.has(args[i])) i++; i++; }
  return { sub: (args[i] ?? '').toLowerCase(), rest: args.slice(i + 1) };
}
const GIT_ASK = new Set(['commit', 'push', 'pull', 'merge', 'rebase', 'reset', 'revert', 'cherry-pick', 'am', 'clean',
  'filter-branch', 'filter-repo', 'update-ref', 'replace', 'symbolic-ref']);
// Always denied for Sentinel. Mutating forms of branch, tag, remote, config, reflog and stash drop/clear are
// handled by gitDecision ('ask', which becomes 'deny' for Sentinel); sentinelGit() covers the remaining write forms.
const GIT_SENTINEL_DENY = new Set(['add', 'rm', 'mv', 'checkout', 'switch', 'restore', 'apply', 'init', 'clone',
  'fetch', 'submodule', 'notes', 'gc', 'prune', 'repack', 'lfs', 'bisect']);
const LIST_FLAGS = ['-l', '--list', '-a', '--all', '-r', '--remotes', '-v', '-vv', '--contains', '--no-contains', '--merged', '--no-merged', '--points-at', '--show-current', '--format=', '--sort=', '-n'];
function sentinelGit(args) {
  const { sub, rest } = gitSub(args);
  if (GIT_SENTINEL_DENY.has(sub)) return `git ${sub} can change the repository`;
  if (sub === 'format-patch' && !rest.includes('--stdout')) return 'git format-patch writes patch files';
  if (rest.some((a) => /^--output(=|$)/.test(a)) || (sub === 'archive' && rest.some((a) => a === '-o'))) return `git ${sub} --output writes a file`;
  if (sub === 'stash' && !['list', 'show'].includes((rest[0] ?? '').toLowerCase())) return 'git stash changes the working tree';
  if (sub === 'worktree' && (rest[0] ?? '').toLowerCase() !== 'list') return 'git worktree changes the repository';
  if ((sub === 'branch' || sub === 'tag') && rest.some((a) => !a.startsWith('-')) && !has(rest, ...LIST_FLAGS)) return `git ${sub} <name> creates a ${sub}`;
  return null;
}
const has = (rest, ...flags) => rest.some((a) => flags.includes(a) || flags.some((f) => f.endsWith('=') && a.startsWith(f)));

// F6 (owner-approved): commands that can discard or remove uncommitted work. `git reset` and `git clean` are in
// GIT_ASK. Ordinary branch changes (`git switch <branch>`, `git checkout <branch>`, `-b`/`-c` to create one) are not
// intercepted: git refuses them when they would overwrite local changes. A bare `git checkout <path>` without `--`
// can't be told apart from `git checkout <branch>` by text alone and is not intercepted (docs/agent-setup.md §8.4).
// Long option given in full or as an abbreviation git accepts (`--forc`, `--disc`, `--work`). Ambiguous abbreviations
// also match; git rejects those itself, so the only cost is an extra prompt.
const longOpt = (rest, ...names) => rest.some((a) => {
  const n = a.split('=')[0].toLowerCase();
  return n.startsWith('--') && n.length >= 4 && names.some((full) => full.startsWith(n));
});
// Letters in short-option clusters (`-qf`, `-SW`). Reading stops at a letter that takes a value (`-bname`, `-sHEAD`).
function shortFlags(rest, valueLetters = '') {
  const out = new Set();
  for (const a of rest) {
    if (!/^-[a-zA-Z]/.test(a) || a.startsWith('--')) continue;
    for (const ch of a.slice(1)) { out.add(ch); if (valueLetters.includes(ch)) break; }
  }
  return out;
}
const anyOf = (set, letters) => [...letters].some((ch) => set.has(ch));

export function discardDecision(sub, rest) {
  const first = (rest[0] ?? '').toLowerCase();
  if (sub === 'restore') {
    // `git restore --staged <path>` only unstages; any other form (default, -W/--worktree, --source) overwrites files.
    const f = shortFlags(rest, 's');
    const staged = longOpt(rest, '--staged') || f.has('S');
    const worktree = longOpt(rest, '--worktree') || f.has('W');
    if (!staged || worktree) return 'git restore overwrites uncommitted changes in the working tree.';
    return null;
  }
  if (sub === 'checkout') {
    const dd = rest.indexOf('--');
    if (dd > -1 && dd < rest.length - 1) return 'git checkout -- <path> overwrites uncommitted changes in those files.';
    if (rest.some((a) => a === '.' || a === './' || a === ':/' || a === '*')) return 'git checkout . overwrites uncommitted changes.';
    if (anyOf(shortFlags(rest, 'bB'), 'fpmB') || longOpt(rest, '--force', '--ours', '--theirs', '--patch', '--merge', '--conflict', '--pathspec-from-file'))
      return 'git checkout with --force, -B, --ours/--theirs, --patch, --merge or a pathspec file can discard uncommitted changes or reset a branch.';
    return null;
  }
  if (sub === 'switch') {
    if (anyOf(shortFlags(rest, 'cC'), 'fmC') || longOpt(rest, '--discard-changes', '--force', '--force-create', '--merge', '--conflict'))
      return 'git switch with --discard-changes, --force, --merge or -C can discard uncommitted changes or reset a branch.';
    return null;
  }
  if (sub === 'stash') {
    if (!['list', 'show'].includes(first)) return `git stash${first ? ' ' + first : ''} changes the working tree or the stash list.`;
    return null;
  }
  if (sub === 'rm' && (shortFlags(rest).has('f') || longOpt(rest, '--force')))
    return 'git rm --force deletes files even when they have uncommitted changes.';
  if (sub === 'checkout-index' && (anyOf(shortFlags(rest), 'fa') || longOpt(rest, '--force', '--all')))
    return 'git checkout-index -f/-a overwrites working-tree files.';
  if (sub === 'read-tree' && (shortFlags(rest).has('u') || longOpt(rest, '--reset')))
    return 'git read-tree -u/--reset can overwrite working-tree files.';
  if (sub === 'worktree' && first === 'remove' && (shortFlags(rest).has('f') || longOpt(rest, '--force')))
    return 'git worktree remove --force deletes a worktree with uncommitted changes.';
  if (sub === 'submodule' && first === 'foreach') return 'git submodule foreach runs arbitrary commands in every submodule.';
  return null;
}

function gitDecision(args) {
  const { sub, rest } = gitSub(args);
  if (sub === 'push') {
    if (has(rest, '--mirror') || rest.some((a) => /^--for/.test(a) || /^\+/.test(a) || (/^-[a-z]*f/.test(a) && !a.startsWith('--'))))
      return { decision: 'deny', reason: 'Force push is forbidden in this project (no history rewriting).' };
    return { decision: 'ask', reason: 'git push needs owner approval.' };
  }
  if (GIT_ASK.has(sub)) return { decision: 'ask', reason: `git ${sub} changes history or the working tree and needs owner approval.` };
  if (sub === 'branch' && has(rest, '-d', '-D', '--delete', '-m', '-M', '--move', '-c', '-C', '--copy', '-f', '--force', '--set-upstream-to=', '-u'))
    return { decision: 'ask', reason: 'Deleting, renaming or forcing a branch needs owner approval.' };
  if (sub === 'tag' && rest.length && !has(rest, '-l', '--list', '-n', '--contains', '--points-at'))
    return { decision: 'ask', reason: 'Creating or deleting a tag needs owner approval.' };
  if (sub === 'remote' && ['add', 'remove', 'rm', 'rename', 'set-url', 'set-head', 'prune'].includes((rest[0] ?? '').toLowerCase()))
    return { decision: 'ask', reason: 'Changing git remotes needs owner approval.' };
  if (sub === 'stash' && ['drop', 'clear'].includes((rest[0] ?? '').toLowerCase()))
    return { decision: 'ask', reason: 'Dropping stashes needs owner approval.' };
  const discard = discardDecision(sub, rest);
  if (discard) return { decision: 'ask', reason: `${discard} It needs owner approval.` };
  if (sub === 'reflog' && ['expire', 'delete'].includes((rest[0] ?? '').toLowerCase()))
    return { decision: 'ask', reason: 'Expiring the reflog needs owner approval.' };
  if (sub === 'config' && !has(rest, '--get', '--get-all', '--get-regexp', '-l', '--list', '--show-origin') && (rest.filter((a) => !a.startsWith('-')).length >= 2 || has(rest, '--unset', '--unset-all', '--add', '--replace-all', '--remove-section', '--rename-section', '-e', '--edit')))
    return { decision: 'ask', reason: 'Changing git config needs owner approval.' };
  return null;
}

// ---------- packages ----------
const JS_PM = new Set(['npm', 'pnpm', 'yarn', 'bun', 'cnpm']);
const PM_ASK = new Set(['install', 'i', 'in', 'isntall', 'add', 'ci', 'uninstall', 'un', 'unlink', 'remove', 'rm', 'r',
  'update', 'up', 'upgrade', 'link', 'ln', 'dedupe', 'prune', 'exec', 'x', 'dlx', 'create', 'init', 'publish', 'unpublish', 'version', 'global']);
const PM_SENTINEL_OK = new Set(['test', 't', 'run', 'run-script', 'ls', 'list', 'll', 'la', 'view', 'info', 'outdated', 'audit', 'why', 'explain', 'help', '-v', '--version', 'root', 'bin']);
const SYSTEM_PM = new Set(['winget', 'choco', 'scoop', 'brew', 'apt', 'apt-get', 'dnf', 'yum', 'pacman', 'snap']);
const OTHER_INSTALLERS = { pip: ['install', 'uninstall', 'download'], pip3: ['install', 'uninstall', 'download'], pipx: ['install', 'uninstall', 'run', 'inject'],
  uv: ['add', 'remove', 'pip', 'tool', 'sync'], cargo: ['install', 'add', 'remove'], gem: ['install', 'uninstall'], go: ['install', 'get'], dotnet: ['tool', 'add'] };
const PM_VALUE_OPTS = new Set(['--prefix', '-C', '--dir', '--cwd', '--workspace', '-w', '--filter', '-F', '--registry', '--cache', '--userconfig', '--location']);
function pmSub(args) {
  for (let i = 0; i < args.length; i++) {
    if (PM_VALUE_OPTS.has(args[i])) { i++; continue; }
    if (!args[i].startsWith('-')) return args[i].toLowerCase();
  }
  return null;
}
const isGlobal = (args) => args.some((a) => ['-g', '--global', '--location=global'].includes(a)) || (args[0] ?? '').toLowerCase() === 'global';

function packageDecision(program, args) {
  if (JS_PM.has(program)) {
    const sub = pmSub(args) ?? (program === 'yarn' || program === 'bun' ? 'install' : '');
    if (isGlobal(args) && (PM_ASK.has(sub) || sub === 'global')) return { decision: 'deny', reason: 'Global package installs are forbidden in this project.' };
    if (PM_ASK.has(sub) || (sub === 'audit' && args.includes('fix'))) return { decision: 'ask', reason: `${program} ${sub} changes dependencies and needs owner approval.` };
    return null;
  }
  if (['npx', 'pnpx', 'bunx'].includes(program)) return { decision: 'ask', reason: `${program} can download and run packages; it needs owner approval.` };
  if (SYSTEM_PM.has(program)) return { decision: 'deny', reason: 'System-wide package installs are forbidden in this project.' };
  if (program === 'python' || program === 'python3' || program === 'py') {
    const m = args.indexOf('-m');
    if (m > -1 && ['pip', 'pip3'].includes(args[m + 1]) && ['install', 'uninstall'].includes(args[m + 2])) return { decision: 'ask', reason: 'pip install needs owner approval.' };
  }
  const verbs = OTHER_INSTALLERS[program];
  if (verbs && verbs.includes((args[0] ?? '').toLowerCase())) return { decision: 'ask', reason: `${program} ${args[0]} changes dependencies and needs owner approval.` };
  return null;
}

// ---------- deployment and GitHub mutations ----------
function deployDecision(program, args) {
  const a0 = (args[0] ?? '').toLowerCase(); const a1 = (args[1] ?? '').toLowerCase();
  if (program === 'netlify' || program === 'ntl') return { decision: 'ask', reason: 'Netlify commands need owner approval (deployment).' };
  if (['vercel', 'firebase', 'wrangler', 'surge'].includes(program)) return { decision: 'ask', reason: `${program} can deploy; it needs owner approval.` };
  if (program === 'gh') {
    const mut = { pr: ['create', 'merge', 'close', 'edit', 'reopen', 'ready', 'review', 'comment'], release: ['create', 'delete', 'edit', 'upload'],
      repo: ['create', 'delete', 'edit', 'fork', 'rename', 'archive', 'sync'], issue: ['create', 'close', 'edit', 'delete', 'comment', 'reopen'],
      workflow: ['run', 'enable', 'disable'], secret: ['set', 'delete'], variable: ['set', 'delete'], gist: ['create', 'new', 'edit', 'delete', 'clone'] };
    if ((mut[a0] ?? []).includes(a1)) return { decision: 'ask', reason: `gh ${a0} ${a1} changes GitHub state and needs owner approval.` };
    if (a0 === 'api') {
      const method = (() => { for (let i = 0; i < args.length; i++) {
        const x = args[i];
        if (x === '-X' || x === '--method') return args[i + 1] ?? '';
        const m = /^(?:-X|--method=)(.+)$/.exec(x); if (m) return m[1];
      } return null; })();
      const sendsBody = args.some((x) => /^(-f|-F|--field|--raw-field|--input)(=|$)/.test(x) || /^-[fF].+/.test(x));
      if ((method && !/^get$/i.test(method)) || (sendsBody && !(method && /^get$/i.test(method))))
        return { decision: 'ask', reason: 'A gh api call that can change GitHub (non-GET method or request fields) needs owner approval.' };
    }
  }
  return null;
}

// ---------- sentinel read-only ----------
const WRITE_PROGRAMS = new Set(['rm', 'rmdir', 'del', 'erase', 'mv', 'move', 'cp', 'copy', 'xcopy', 'robocopy', 'mkdir', 'md', 'touch',
  'tee', 'truncate', 'dd', 'chmod', 'chown', 'ln', 'install', 'patch', 'shred', 'unlink', 'rename', 'ren',
  'set-content', 'add-content', 'out-file', 'new-item', 'remove-item', 'move-item', 'copy-item', 'rename-item', 'clear-content',
  'set-itemproperty', 'new-itemproperty', 'remove-itemproperty', 'export-csv', 'export-clixml', 'expand-archive', 'compress-archive',
  'ni', 'ri', 'mi', 'cpi', 'rni', 'sc', 'ac', 'clc']);
// Output redirection to a file. Allows fd duplication (2>&1, >&2) and the null device (/dev/null, $null, NUL).
// Ignores => and -> (arrows). Quoted '>' characters are still treated as redirection (conservative).
export function writesFile(command) {
  const re = /(^|[^=\-<>])(\d+|&)?(>>?)(&|\|)?\s*([^\s;|&<>]*)/g;
  for (let m; (m = re.exec(String(command)));) {
    const dup = m[4] === '&'; const target = m[5];
    if (dup && /^(\d+|-)$/.test(target)) continue;
    if (!target) { if (dup) continue; continue; }
    if (/^(\/dev\/null|\$null|nul)$/i.test(target)) continue;
    return true;
  }
  return false;
}

function sentinelWrite(program, args) {
  if (WRITE_PROGRAMS.has(program)) return `${program} changes files`;
  if (program === 'sed' && args.some((a) => /^-[a-z]*i/.test(a) || a.startsWith('--in-place'))) return 'sed -i edits files';
  if (program === 'perl' && args.some((a) => /^-[a-z]*i/.test(a))) return 'perl -i edits files';
  if (program === 'git') { const g = sentinelGit(args); if (g) return g; }
  if (JS_PM.has(program) && pmSub(args) === 'config') { const verb = (args.filter((a) => !a.startsWith('-'))[1] ?? '').toLowerCase(); if (!['get', 'list', 'ls'].includes(verb)) return `${program} config ${verb} changes configuration`; return null; }
  if (JS_PM.has(program)) { const sub = pmSub(args) ?? (args.includes('--version') || args.includes('-v') ? '--version' : ''); if (!PM_SENTINEL_OK.has(sub) || (sub === 'audit' && args.includes('fix'))) return `${program} ${sub} is not an allowed review command`; }
  if (program === 'wget') return 'wget writes files by default';
  if (program === 'curl' && args.some((a) => /^--(output|remote-name|remote-name-all|output-dir)(=|$)/.test(a) || /^-[a-zA-Z]*[oO]/.test(a) && !a.startsWith('--'))) return 'curl -o/-O writes a file';
  if ((program === 'invoke-webrequest' || program === 'iwr' || program === 'invoke-restmethod' || program === 'irm') && args.some((a) => /^-outfile$/i.test(a))) return 'download to a file';
  if (program === 'powershell-encoded') return 'encoded PowerShell commands are not allowed';
  return null;
}

export function decide(command, { agentType } = {}) {
  const sentinel = agentType === 'sentinel';
  if (sentinel && writesFile(command)) return { decision: 'deny', reason: 'Sentinel is read-only: output redirection to a file.' };
  let ask = null;
  for (const { program, args } of commands(command)) {
    const d = (program === 'git' ? gitDecision(args) : null) ?? packageDecision(program, args) ?? deployDecision(program, args);
    if (d?.decision === 'deny') return d;
    if (d?.decision === 'ask') {
      if (sentinel) return { decision: 'deny', reason: `Sentinel is read-only: ${d.reason}` };
      ask ??= d;
    }
    if (sentinel) {
      const w = sentinelWrite(program, args);
      if (w) return { decision: 'deny', reason: `Sentinel is read-only: ${w}.` };
    }
  }
  return ask ?? { decision: null, reason: '' };
}
