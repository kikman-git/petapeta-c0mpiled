import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

import { feedbackSignals } from './feedback-signals.mjs';

const signals = [
  ...Object.keys(feedbackSignals).map(topic => [
    'edit-' + topic, 'bookchat', `jsonPayload.message="chat.edit_feedback" AND jsonPayload.topic="${topic}"`, 1,
  ]),
  ['picture-errors', 'picturepaint', 'jsonPayload.message=~"^(Error: )?picture[.]failed"', 3],
  ['chat-errors', 'bookchat', 'jsonPayload.message=~"^(Error: )?chat[.]failed"', 3],
  ['slow-pictures', 'picturepaint', 'jsonPayload.message="picture.done" AND jsonPayload.ms>=60000', 5],
];

let selected = '';
for (const [signal, service, match, threshold] of signals) {
  const filter = `resource.type="cloud_run_revision" AND resource.labels.service_name="${service}" AND ${match}`;
  const rows = execFileSync(
    'gcloud',
    [
      'logging',
      'read',
      filter,
      '--project',
      process.env.LOG_PROJECT,
      '--freshness=1h',
      '--limit=100',
      '--format=value(timestamp)',
    ],
    { encoding: 'utf8' },
  ).trim();
  const count = rows ? rows.split('\n').length : 0;
  console.log(
    `${signal}: ${count === 100 ? '100+' : count} matching events in the last hour (threshold ${threshold})`,
  );
  if (selected || count < threshold) continue;
  const pending = execFileSync(
    'gh',
    ['pr', 'list', '--state', 'open', '--search', 'head:factory/' + signal + '-', '--json', 'headRefName'],
    { encoding: 'utf8' },
  );
  if (!JSON.parse(pending).some((pr) => pr.headRefName.startsWith('factory/' + signal + '-'))) {
    selected = signal;
    appendFileSync(process.env.GITHUB_OUTPUT, `signal=${signal}\ncount=${count}\n`);
  }
}
