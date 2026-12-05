import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const paths = git('diff', '--cached', '--name-status', '--no-renames').trim().split('\n');
const editable = /^M\tweb\/src\/(?:CreditBalance\.tsx|Shelf\.tsx|Maker\.tsx|app\.css|i18n\.ts)$/;
if (!paths.every(path => editable.test(path))) throw Error('Expected a change to an existing balance UI file');
process.stdout.write(git('diff', '--cached', '--binary'));
