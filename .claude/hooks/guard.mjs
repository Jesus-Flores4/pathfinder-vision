// PreToolUse hook (configured in .claude/settings.json) for the Bash and PowerShell tools.
// Reads the hook JSON on stdin and prints a permission decision from policy.mjs.
// Fails closed: if the input can't be parsed or the policy throws, it asks for approval.
import { decide } from './policy.mjs';

const out = (decision, reason) => {
  if (!decision) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: `[pathfinder guard] ${reason}` } }));
};

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw);
    if (!['Bash', 'PowerShell'].includes(input.tool_name)) return;
    const cmd = input.tool_input?.command;
    if (typeof cmd !== 'string') return out('ask', 'Could not read the command; asking to be safe.');
    const r = decide(cmd, { agentType: input.agent_type });
    out(r.decision, r.reason);
  } catch (e) {
    out('ask', `Guard error (${e?.message ?? e}); asking to be safe.`);
  }
});
