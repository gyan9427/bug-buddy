import type { Evidence } from './advisory.types';

const clean = (v: string) => v.trim().slice(0, 100);

/** Reads declared Node.js versions from a project file. Nothing is executed. */
export function projectEvidence(name: string, content: string): Evidence[] {
  const found = (source: string, value: string): Evidence => ({ source, value: clean(value), kind: 'project' });
  if (name === '.nvmrc' || name === '.node-version') {
    const line = content.split('\n').map((l) => l.replace(/#.*/, '').trim()).find(Boolean);
    return line ? [found(name, line.replace(/^v/, ''))] : [];
  }
  if (name === 'package.json') {
    try {
      const json = JSON.parse(content) as { engines?: { node?: unknown }; volta?: { node?: unknown } };
      return [
        ...(typeof json.engines?.node === 'string' ? [found('package.json engines.node', json.engines.node)] : []),
        ...(typeof json.volta?.node === 'string' ? [found('package.json volta.node', json.volta.node)] : []),
      ];
    } catch {
      return [];
    }
  }
  // Dockerfile: official node images only; variables and other images are not guessed.
  return [...content.matchAll(/^[ \t]*FROM[ \t]+(?:--platform=\S+[ \t]+)?(?:docker\.io\/(?:library\/)?)?node:(\d+(?:\.\d+){0,2})(?=[-@\s]|$)/gim)]
    .map((m) => found('Dockerfile', m[1]));
}

export const PROJECT_FILES = ['package.json', '.nvmrc', '.node-version', 'Dockerfile'];
