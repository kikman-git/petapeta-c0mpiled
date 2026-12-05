import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { delimiter } from 'node:path';

for (const [example, local] of [['backend/functions/.env.example', 'backend/functions/.env.local'], ['backend/functions/.secret.example', 'backend/functions/.secret.local']]) {
  if (!existsSync(local)) { copyFileSync(example, local); console.log(`Made ${local}; put your models and keys there (see README).`); }
}

// The Firestore emulator needs Java; Homebrew's openjdk is keg-only, so it is not on PATH by default.
const java = [process.env.JAVA_HOME, '/opt/homebrew/opt/openjdk@21', '/usr/local/opt/openjdk@21', '/opt/homebrew/opt/openjdk'].find(home => home && existsSync(`${home}/bin/java`));
if (!java && spawnSync('java', ['-version']).status !== 0) {
  console.error('The Firestore emulator needs Java 21+: `brew install openjdk@21` on macOS, or any JDK on your PATH.');
  process.exit(1);
}
const env = { ...process.env, ...(java ? { JAVA_HOME: java, PATH: `${java}/bin${delimiter}${process.env.PATH}` } : {}) };

const run = (name, args) => {
  const child = spawn('pnpm', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const print = chunk => process.stdout.write(String(chunk).replace(/^(?=.)/gm, `[${name}] `));
  child.stdout.on('data', print);
  child.stderr.on('data', print);
  child.on('exit', code => { if (code) console.log(`[${name}] exited with ${code}`); stop(); });
  return child;
};

const children = [
  run('functions', ['--filter', 'ehon-functions', 'watch']),
  run('emulators', ['--filter', 'ehon-backend', 'emulators']),
  run('web', ['--filter', 'ehon-web', 'dev']),
];
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGINT');
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
console.log('Open http://127.0.0.1:5183 once the emulators say "All emulators ready".');
