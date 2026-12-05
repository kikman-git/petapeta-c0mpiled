import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';

import { feedbackSignals } from './feedback-signals.mjs';

const { SIGNAL, COUNT, RUNNER_TEMP, GITHUB_RUN_ID } = process.env;
if (
  !['chat-errors', 'picture-errors', 'slow-pictures', ...Object.keys(feedbackSignals).map(topic => 'edit-' + topic)].includes(SIGNAL) ||
  !/^\d+$/.test(COUNT) ||
  !/^\d+$/.test(GITHUB_RUN_ID)
)
  throw Error('Invalid incident');
const testFile = `backend/functions/test/factory-${SIGNAL}-${GITHUB_RUN_ID}.test.ts`;
const issue = `Production observed ${COUNT} ${SIGNAL} events in the last hour. Counts are capped at 100. These are symptoms; inspect source for an independently demonstrable defect. ${feedbackSignals[SIGNAL.replace(/^edit-/, '')] ?? ''} Use a fictional reproduction and retain content, permission and resource safeguards. A legitimate refusal or an already-working edit needs no patch.`;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
function agent(prompt, edit = false) {
  const tools = edit ? 'Read,Grep,Glob,Edit,Write' : 'Read,Grep,Glob';
  return execFileSync(
    'claude',
    [
      '-p',
      '--model',
      'opus',
      '--restricted',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--tools',
      tools,
      '--allowedTools',
      tools,
      '--max-budget-usd',
      '2',
      '--output-format',
      'text',
    ],
    { input: prompt, encoding: 'utf8', timeout: 300000 },
  ).trim();
}
function staged() {
  git('add', '-A');
  return git('diff', '--cached', '--name-only', '-z').split('\0').filter(Boolean);
}

const diagnosis = agent(
  issue +
    ' Inspect the relevant backend code. End with a single line PROCEED if you found a concrete source-level defect with a deterministic reproduction. Otherwise end with OBSERVE. Explain your evidence.',
);
console.log(diagnosis);
const verdict = diagnosis.split('\n').at(-1);
if (verdict === 'OBSERVE') process.exit(0);
if (verdict !== 'PROCEED') throw Error('Triage did not return a verdict');

agent(
  `You are QA. Based on this diagnosis, write one deterministic regression test in ${testFile}. Drive an existing production entry point. It must compile and fail an assertion on the current product. Change only this new file. Diagnosis:\n${diagnosis}`,
  true,
);
const qaFiles = staged();
if (qaFiles.length !== 1 || qaFiles[0] !== testFile) throw Error('QA must add the regression test');
const testPatch = git('diff', '--cached', '--', testFile);
writeFileSync(RUNNER_TEMP + '/regression.patch', testPatch);
agent(
  `You implement PetaPeta fixes. Read ${testFile}. Fix the underlying defect with a narrow change under backend/functions/src. Keep the QA test and existing tests intact. Diagnosis:\n${diagnosis}`,
  true,
);
const files = staged();
if (
  !files.some((path) => path.startsWith('backend/functions/src/')) ||
  files.some((path) => path !== testFile && !/^backend\/functions\/src\/[\w/-]+\.ts$/.test(path)) ||
  git('diff', '--cached', '--', testFile) !== testPatch
)
  throw Error('Implementation escaped its scope');
const patch = git('diff', '--cached');
const review = agent(
  'Review the proposed diff against the diagnosis. Reject unsupported fixes, weakened tests, unrelated edits or sensitive data. End with a single line APPROVE or CHANGES.\n' +
    diagnosis +
    '\n' +
    patch,
);
console.log(review);
if (review.split('\n').at(-1) !== 'APPROVE') throw Error('QA review requested changes');
writeFileSync(RUNNER_TEMP + '/product.patch', git('diff', '--cached', '--', 'backend/functions/src'));
appendFileSync(process.env.GITHUB_OUTPUT, `ready=true\ntest=${testFile}\n`);
