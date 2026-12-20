import { runTests } from '@vscode/test-electron';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** Each suite gets its own VS Code, on a throwaway copy of its folder. */
const SUITES = [
  { suite: 'suite.js', folder: 'demo' },
  { suite: 'buggy.js', folder: 'test/buggy' },
  { suite: 'security.js', folder: 'demo' },
];

async function run(suite: string, folder: string): Promise<void> {
  const root = path.resolve(__dirname, '../..');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-buddy-test-'));
  const workspace = path.join(temp, 'workspace');
  // Work on a copy so the sample files are never modified.
  fs.cpSync(path.join(root, folder), workspace, { recursive: true });

  // A shell opened from VS Code carries variables that stop a second instance starting.
  for (const key of Object.keys(process.env)) {
    if (key === 'ELECTRON_RUN_AS_NODE' || key.startsWith('VSCODE_') && key !== 'VSCODE_EXECUTABLE_PATH') delete process.env[key];
  }
  try {
    await runTests({
      // Unset: a matching VS Code is downloaded into .vscode-test/.
      vscodeExecutablePath: process.env.VSCODE_EXECUTABLE_PATH,
      extensionDevelopmentPath: root,
      extensionTestsPath: path.join(__dirname, suite),
      launchArgs: [
        workspace,
        '--disable-extensions',
        '--disable-workspace-trust',
        `--user-data-dir=${path.join(temp, 'user')}`,
        `--extensions-dir=${path.join(temp, 'extensions')}`,
        ...(process.env.BUG_BUDDY_TEST_ARGS?.split(' ') ?? []),
      ],
    });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  // BUG_BUDDY_SUITE runs one of them, so they can also be run side by side.
  const only = process.env.BUG_BUDDY_SUITE;
  for (const { suite, folder } of SUITES) if (!only || suite === `${only}.js`) await run(suite, folder);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
