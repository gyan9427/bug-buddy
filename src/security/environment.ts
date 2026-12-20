import { execFile } from 'child_process';
import * as os from 'os';
import * as vscode from 'vscode';
import type { Evidence } from '../core/security/advisory.types';
import { PROJECT_FILES, projectEvidence } from '../core/security/project.parser';

/** `node --version` from PATH, run outside the workspace so nothing in the project is picked up. */
function localRuntime(): Promise<Evidence[]> {
  return new Promise((resolve) => {
    execFile('node', ['--version'], { cwd: os.homedir(), timeout: 3000 }, (error, stdout) => {
      const version = /^v(\d+\.\d+\.\d+\S*)/.exec(String(stdout).trim())?.[1];
      resolve(!error && version ? [{ source: 'local Node.js (node --version)', value: version, kind: 'runtime' }] : []);
    });
  });
}

/** Looks only at the root of each workspace folder. */
export async function detectNodeVersions(): Promise<Evidence[]> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const reads = folders.flatMap((folder) =>
    PROJECT_FILES.map(async (name) => {
      try {
        const uri = vscode.Uri.joinPath(folder.uri, name);
        if ((await vscode.workspace.fs.stat(uri)).size > 512 * 1024) return [];
        const found = projectEvidence(name, Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'));
        return folders.length > 1 ? found.map((e) => ({ ...e, source: `${folder.name}: ${e.source}` })) : found;
      } catch {
        return [];
      }
    }),
  );
  return (await Promise.all([...reads, localRuntime()])).flat();
}
