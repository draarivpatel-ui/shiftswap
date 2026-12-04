// The script behind the 30-second judge demo. Every phase is computed by the
// real validation engine on a fresh copy of the sample week, so the demo never
// edits the board stored in the browser and never shows a canned result.
import {
  acceptTrade,
  createSampleBoard,
  defaultPolicy,
  evaluateBoardPolicy,
  policyRules,
  shiftLabel,
  validateTrade
} from './core.js';

export const JUDGE_TOTAL_MS = 30000;

// The same two sample trades the swap desk offers as examples.
export const JUDGE_TRADES = [
  {
    key: 'fail',
    label: 'A trade that breaks the rest gap',
    trade: { sourceShiftId: 'mon-open', sourceWorkerId: 'noor', counterWorkerId: 'jamie', counterShiftId: 'wed-open' }
  },
  {
    key: 'pass',
    label: 'A trade that passes all four rules',
    trade: { sourceShiftId: 'wed-close', sourceWorkerId: 'maya', counterWorkerId: 'alex', counterShiftId: 'thu-open' }
  }
];

const REPUBLISH_LABEL = 'Accept the trade and republish the week';

function workerName(board, workerId) {
  return board.staff.find((worker) => worker.id === workerId).name;
}

function shiftName(board, shiftId) {
  return shiftLabel(board.shifts.find((shift) => shift.id === shiftId));
}

function tradeLine(board, trade) {
  const giving = workerName(board, trade.sourceWorkerId);
  const taking = workerName(board, trade.counterWorkerId);
  return `${giving} trades ${shiftName(board, trade.sourceShiftId)} with ${taking} for ${shiftName(board, trade.counterShiftId)}.`;
}

function rulesOf(validation) {
  return validation.ruleResults.map((rule) => ({ code: rule.code, name: rule.name, passed: rule.passed }));
}

function firstFailure(validation) {
  for (const rule of validation.ruleResults) {
    const worker = rule.workers.find((item) => !item.passed);
    if (worker) return { rule, worker };
  }
  return null;
}

function movesLine(board, diff) {
  return diff
    .filter((entry) => entry.op === 'assign')
    .map((entry) => `${workerName(board, entry.workerId)} takes ${shiftName(board, entry.shiftId)}`)
    .join('. ');
}

// One judged trade, described only with values the engine returned.
function judgedView(board, entry) {
  const { validation } = entry;
  const rules = rulesOf(validation);
  const passedCount = rules.filter((rule) => rule.passed).length;
  if (!validation.ok) {
    const failure = firstFailure(validation);
    const fallback = validation.errors.join(' ') || 'The trade could not be evaluated.';
    return {
      kind: 'reject',
      rules,
      mark: failure ? failure.rule.code : 'R',
      verdict: failure ? `Rejected by ${failure.rule.code} ${failure.rule.name}` : 'Rejected',
      detail: failure ? `${tradeLine(board, entry.trade)} ${failure.worker.message}` : fallback
    };
  }
  const hours = validation.ruleResults.find((rule) => rule.ruleId === 'max-weekly-hours');
  return {
    kind: 'pass',
    rules,
    mark: `${passedCount}/${rules.length}`,
    verdict: `${passedCount} of ${rules.length} rules pass for both workers`,
    detail: `${tradeLine(board, entry.trade)} ${hours ? hours.workers.map((worker) => worker.message).join(' ') : ''}`.trim()
  };
}

// Returns the three phases in playback order plus the resting and closing
// summaries. All text is derived from engine results.
export function buildJudgeScript(policy = defaultPolicy()) {
  const board = createSampleBoard();
  const judged = JUDGE_TRADES.map((entry) => {
    const validation = validateTrade(board, entry.trade, policy);
    return {
      key: entry.key,
      label: entry.label,
      trade: entry.trade,
      validation,
      accepted: validation.ok ? acceptTrade(board, entry.trade, policy) : null
    };
  });
  const [first, second] = judged;
  const revision = second.accepted ? second.accepted.board.revision : board.revision;
  const viewOf = (entry, label) => ({ label, trade: entry.trade, ...judgedView(board, entry) });

  const phases = [
    viewOf(first, first.label),
    viewOf(second, second.label),
    {
      label: REPUBLISH_LABEL,
      trade: second.trade,
      rules: rulesOf(second.validation),
      mark: second.accepted ? `Rev ${revision}` : 'None',
      verdict: second.accepted ? `Republished as revision ${revision}` : 'Nothing was republished',
      detail: second.accepted
        ? `${movesLine(board, second.accepted.diff)}. The print payload would carry revision ${revision}.`
        : 'The second trade did not pass, so there is nothing to republish.',
      kind: second.accepted ? 'pass' : 'reject'
    }
  ];

  const failures = evaluateBoardPolicy(board, policy).length;
  const ruleCount = policyRules(policy).length;
  const acceptedCount = judged.filter((entry) => entry.validation.ok).length;
  const waiting = policyRules(policy).map((rule) => ({ code: rule.code, name: rule.name, passed: null }));

  return {
    totalMs: JUDGE_TOTAL_MS,
    phaseMs: JUDGE_TOTAL_MS / phases.length,
    board,
    judged,
    phases,
    resting: {
      mark: String(ruleCount),
      verdict: `${ruleCount} named rules checked on every trade`,
      detail: `${failures} rule failures across ${board.staff.length} staff on the sample week, verified on this page. Press the button to watch two trades get judged.`,
      rules: waiting
    },
    closing: {
      mark: String(judged.length),
      verdict: `${judged.length} trades judged, ${judged.length - acceptedCount} rejected, ${acceptedCount} accepted`,
      detail: second.accepted
        ? `The accepted trade republishes the week as revision ${revision}. Your own board was not changed.`
        : 'No trade was accepted, so nothing was republished. Your own board was not changed.',
      rules: rulesOf(second.validation)
    }
  };
}
