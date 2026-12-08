// Unit tests for the PreToolUse guard (node --test .claude/hooks/tests/). No dependencies, no side effects:
// nothing here runs git, npm or any deploy command; commands are only classified as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decide, commands, gitSub } from '../policy.mjs';

const main = (c) => decide(c).decision;
const sentinel = (c) => decide(c, { agentType: 'sentinel' }).decision;
const guard = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs');

test('git mutations ask, including variants that prefix rules miss', () => {
  for (const c of ['git commit -m x', 'git push origin main', 'git -C . push origin main', 'git -c push.default=current push',
    'git --no-pager commit --amend', 'git merge main', 'git rebase main', 'git reset --hard HEAD~1', 'git pull origin main',
    'git cherry-pick abc', 'git revert abc', 'git clean -fd', 'git branch -D old', 'git branch -m a b', 'git tag v1',
    'git remote set-url origin x', 'git stash drop', 'git config user.name x', '"C:/Program Files/Git/cmd/git.exe" push',
    '& "C:\\Program Files\\Git\\cmd\\git.exe" commit -m x', 'cd repo && git push', 'echo hi; git commit -m x', 'FOO=1 git push',
    'bash -c "git push origin main"', 'powershell -Command "git push"', 'echo $(git commit -m x)', 'git status | git push'])
    assert.equal(main(c), 'ask', c);
});

test('force push is denied in every form', () => {
  for (const c of ['git push --force', 'git push -f origin main', 'git -C . push --force-with-lease', 'git push origin +main',
    'git push --mirror', 'git push -uf origin x', 'bash -c "git push --force"'])
    assert.equal(main(c), 'deny', c);
});

test('read-only and routine git commands are not intercepted', () => {
  for (const c of ['git status --short', 'git log -3 --oneline', 'git -C . log -1', 'git diff --stat', 'git show HEAD',
    'git branch --show-current', 'git branch', 'git tag', 'git tag -l', 'git remote -v', 'git config --get user.name',
    'git ls-remote --heads origin', 'git switch -c feature/x', 'git add docs', 'git fetch origin'])
    assert.equal(main(c), null, c);
});

test('dependency changes ask; global and system installs are denied', () => {
  for (const c of ['npm install', 'npm i vite', 'npm ci', 'npm uninstall x', 'npm update', 'pnpm add x', 'yarn', 'yarn add x',
    'bun add x', 'npx netlify deploy', 'npx create-vite', 'pip install requests', 'python -m pip install x', 'uv add x',
    'cargo install x', 'npm --prefix spikes/opencv-worker install', 'npm audit fix'])
    assert.equal(main(c), 'ask', c);
  for (const c of ['npm install -g typescript', 'npm i --global x', 'pnpm add -g x', 'yarn global add x', 'winget install x',
    'choco install x', 'scoop install x', 'brew install x'])
    assert.equal(main(c), 'deny', c);
  for (const c of ['npm test', 'npm run build', 'npm run typecheck', 'npm ls', 'npm audit', 'node scripts/summarize.mjs', 'npm --version'])
    assert.equal(main(c), null, c);
});

test('deployment and GitHub mutations ask', () => {
  for (const c of ['netlify deploy --prod', 'ntl deploy', 'vercel --prod', 'gh pr create --fill', 'gh pr merge 1', 'gh release create v1',
    'gh repo delete x', 'gh api -X POST repos/x/y/pulls', 'gh workflow run ci'])
    assert.equal(main(c), 'ask', c);
  for (const c of ['gh pr view 1', 'gh pr list', 'gh api repos/x/y', 'gh auth status'])
    assert.equal(main(c), null, c);
});

test('sentinel: everything that asks for the main session is denied', () => {
  for (const c of ['git commit -m x', 'git -C . push', 'npm install', 'npx x', 'netlify deploy', 'gh pr merge 1'])
    assert.equal(sentinel(c), 'deny', c);
});

test('sentinel: file-changing commands are denied', () => {
  for (const c of ['echo x > notes.txt', 'echo x >> log.txt', 'cat a 1> b', 'rm -rf dist', 'mv a b', 'cp a b', 'mkdir x', 'touch x',
    'tee out.txt', 'sed -i s/a/b/ f', 'git add .', 'git checkout -- f', 'git restore f', 'git stash', 'git stash pop', 'git switch main', 'git fetch',
    'git branch x', 'git tag v1', 'git worktree add ../x', 'git log -1 | tee /dev/null', 'npm pkg set x=1', 'Set-Content f x', 'Out-File f', 'New-Item f', 'Remove-Item f', 'git log > out.txt',
    'Invoke-WebRequest u -OutFile f', 'curl -o f u', 'bash -c "rm -rf x"'])
    assert.equal(sentinel(c), 'deny', c);
});

test('sentinel: review commands are allowed', () => {
  for (const c of ['git status --short', 'git log -1 --oneline', 'git -C C:/x/y log -1', 'git diff main --stat -- spikes research',
    'git show HEAD:README.md', 'npm test', 'npm run typecheck', 'npm ls', 'node --test tests/unit/', 'ls -la', 'cat README.md',
    'grep -rn foo docs', 'git log -1 2>&1', 'git log 2>/dev/null', 'Get-Content README.md', 'git status > $null',
    'git stash list', 'git branch -a', 'git branch --contains HEAD', 'git branch', 'git tag -l', 'git remote -v', 'git worktree list',
    'git config --get user.name', 'git reflog -5'])
    assert.equal(sentinel(c), null, c);
});

test('parser helpers', () => {
  assert.deepEqual(gitSub(['-C', 'x', '-c', 'a=b', '--no-pager', 'push', 'origin']).sub, 'push');
  assert.deepEqual(commands('A=1 sudo git push && npm i').map((c) => c.program), ['git', 'npm']);
});

const runGuard = (input) => spawnSync(process.execPath, [guard], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });

test('guard.mjs: emits ask / deny JSON, nothing for allowed or other tools', () => {
  const ask = JSON.parse(runGuard({ tool_name: 'Bash', tool_input: { command: 'git -C . push' } }).stdout);
  assert.equal(ask.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.equal(ask.hookSpecificOutput.permissionDecision, 'ask');
  const deny = JSON.parse(runGuard({ tool_name: 'PowerShell', tool_input: { command: 'git push --force' } }).stdout);
  assert.equal(deny.hookSpecificOutput.permissionDecision, 'deny');
  const sen = JSON.parse(runGuard({ tool_name: 'Bash', agent_type: 'sentinel', tool_input: { command: 'echo x > f' } }).stdout);
  assert.equal(sen.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(runGuard({ tool_name: 'Bash', tool_input: { command: 'git status' } }).stdout, '');
  assert.equal(runGuard({ tool_name: 'Read', tool_input: { file_path: 'x' } }).stdout, '');
  for (const r of [runGuard({ tool_name: 'Bash', tool_input: { command: 'git status' } })]) assert.equal(r.status, 0);
});

test('guard.mjs fails closed: unparseable input or missing command asks', () => {
  assert.equal(JSON.parse(runGuard('not json').stdout).hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(JSON.parse(runGuard({ tool_name: 'Bash', tool_input: {} }).stdout).hookSpecificOutput.permissionDecision, 'ask');
});

// Regression tests from Sentinel's final review (F3, F4, F5, F8). Each case was a bypass Sentinel found.
const enc = (s) => Buffer.from(s, 'utf16le').toString('base64');
const CONT = String.fromCharCode(92) + '\n'; // shell line continuation: backslash + newline

test('F3: shell wrappers, continuations, eval and Start-Process are unwrapped', () => {
  for (const c of ['bash -lc "git push origin main"', 'sh -xc "git commit -m x"', 'bash -e -c "git push"', 'cmd.exe /C git push',
    `git -C . ${CONT}push origin main`, `git ${CONT}commit -m x`, `npm ${CONT}install vite`, 'timeout 60 git push origin main',
    'timeout -s KILL 5m npm install', 'echo main | xargs git push origin', 'xargs -n 1 npm install < list.txt', 'eval "git push origin main"',
    'Invoke-Expression "git push"', 'iex "npm install x"', 'Start-Process git -ArgumentList push', 'Start-Process -FilePath npm -ArgumentList "install x"',
    'pwsh -NonInteractive -Command "git push"', `pwsh -EncodedCommand ${enc('git push')}`, 'git push `\norigin main'])
    assert.equal(main(c), 'ask', c);
  assert.equal(main(`powershell -enc ${enc('git push --force')}`), 'deny');
});

test('F4: gh api calls that can change GitHub, and gists, ask', () => {
  for (const c of ['gh api repos/o/r/pulls -f title=x -f head=a -f base=main', 'gh api -XPOST repos/o/r/pulls', 'gh api --method=POST repos/o/r/pulls',
    'gh api --method PATCH repos/o/r', 'gh api repos/o/r/issues -F title=x', 'gh api graphql --raw-field query=x', 'gh api repos/o/r --input body.json',
    'gh gist create notes.txt', 'gh gist edit 123'])
    assert.equal(main(c), 'ask', c);
  for (const c of ['gh api repos/o/r', 'gh api -X GET repos/o/r/pulls -f per_page=1', 'gh api --method=GET repos/o/r', 'gh gist list', 'gh gist view 1'])
    assert.equal(main(c), null, c);
});

test('F8: abbreviated force flags are denied', () => {
  for (const c of ['git push --forc origin main', 'git push --for origin main', 'git push --force-with origin main']) assert.equal(main(c), 'deny', c);
  assert.equal(main('git push --follow-tags origin main'), 'ask');
});

test('F5: more Sentinel write forms are denied', () => {
  for (const c of ['echo x &>f.txt', 'echo x >&f.txt', 'echo x 10>f.txt', 'echo x >| f.txt', 'npm config set foo bar', 'npm pack', 'npm config delete x',
    'git diff --output=f.patch', 'git log --output f.txt', 'git format-patch -1', 'git archive -o a.zip HEAD', 'git bisect start',
    'curl -sLo f https://example.com', 'curl -O https://example.com/f', 'curl --output=f https://example.com', 'wget https://example.com',
    'bash -lc "rm -rf x"', `pwsh -enc ${enc('Get-ChildItem')}`, 'Invoke-RestMethod u -OutFile f'])
    assert.equal(sentinel(c), 'deny', c);
  for (const c of ['node -e "const f = (a) => a"', 'grep -n "a->b" docs/x.md', 'npm config get registry', 'npm config list',
    'git format-patch --stdout -1', 'curl -s https://example.com', 'git diff --stat', 'echo x 2>&1', 'cmd 2>/dev/null', 'git log 1>&2'])
    assert.equal(sentinel(c), null, c);
});

// F6 (owner-approved): commands that can discard or remove uncommitted work ask; ordinary branch changes do not.
test('F6: discarding uncommitted work asks', () => {
  for (const c of ['git restore .', 'git restore src/app.ts', 'git restore -W f', 'git restore --worktree f', 'git restore -SW f',
    'git restore --staged --worktree f', 'git restore -s HEAD~1 f', 'git restore --source=main -- f',
    'git checkout -- .', 'git checkout -- src/app.ts', 'git checkout HEAD -- f', 'git checkout main -- docs', 'git checkout .',
    'git checkout HEAD .', 'git checkout -f main', 'git checkout --force main', 'git checkout --ours f', 'git checkout --theirs f',
    'git checkout -p', 'git checkout -B main', 'git checkout -m main', 'git checkout --pathspec-from-file=list.txt',
    'git switch --discard-changes main', 'git switch -f main', 'git switch --force main', 'git switch -C main', 'git switch -m main',
    'git stash', 'git stash push', 'git stash -u', 'git stash push -- f', 'git stash save x', 'git stash pop', 'git stash apply',
    'git stash branch x', 'git stash drop', 'git stash clear', 'git reset --hard', 'git reset --hard HEAD', 'git reset -- f',
    'git clean -fd', 'git clean -n', 'git rm -f f', 'git rm --force f', 'git rm -rf docs', 'git checkout-index -a -f',
    'git read-tree -u --reset HEAD', 'git -C . restore .', 'bash -lc "git checkout -- ."', 'cd x && git stash'])
    assert.equal(main(c), 'ask', c);
});

test('F6: ordinary branch changes and harmless forms are not intercepted', () => {
  for (const c of ['git switch main', 'git switch -c feature/x', 'git switch --create feature/x', 'git switch -', 'git switch --detach HEAD~1',
    'git checkout main', 'git checkout feature/phase-4-agent-setup', 'git checkout -b feature/x', 'git checkout -', 'git checkout --detach',
    'git restore --staged f', 'git restore -S f', 'git restore --staged .', 'git stash list', 'git stash show -p', 'git rm --cached f', 'git rm f'])
    assert.equal(main(c), null, c);
});

test('F6: discard commands stay denied for Sentinel', () => {
  for (const c of ['git restore --staged f', 'git checkout main', 'git switch main', 'git stash', 'git checkout -- .', 'git rm --cached f'])
    assert.equal(sentinel(c), 'deny', c);
  assert.equal(sentinel('git stash list'), null);
});

// Regression tests from Sentinel's round-3 review (M1, L2): abbreviated long options and combined short flags.
test('M1/L2: abbreviated and combined discard flags ask', () => {
  for (const c of ['git switch --disc main', 'git switch --discard main', 'git switch -qf main', 'git switch -fc x', 'git switch -Cmain',
    'git switch --forc main', 'git switch --merg main', 'git checkout --forc main', 'git checkout --thei f', 'git checkout --patc',
    'git checkout --merg main', 'git checkout -qp', 'git checkout -mq main', 'git checkout -Bmain', 'git checkout -qf main',
    'git checkout --pathspec-from-file list.txt', 'git checkout --conflict=diff3 f', 'git restore --staged --work f', 'git restore --sta --worktree f',
    'git checkout-index -fa', 'git checkout-index --all', 'git read-tree -um HEAD', 'git rm --forc f', 'git worktree remove --force ../x',
    'git worktree remove -f ../x', "git submodule foreach 'git checkout -- .'"])
    assert.equal(main(c), 'ask', c);
  for (const c of ['git switch -c fix/x', 'git switch -cfix', 'git switch --create fix', 'git switch --detach main', 'git switch -q main',
    'git checkout -bfoo', 'git checkout -b fix/x', 'git checkout -q main', 'git checkout --detach main', 'git checkout --track origin/x',
    'git checkout --progress main', 'git restore --sta f', 'git restore -S f', 'git restore -SsHEAD f', 'git rm --cached f',
    'git worktree list', 'git worktree remove ../x', 'git submodule status'])
    assert.equal(main(c), null, c);
});
