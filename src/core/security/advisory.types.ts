// Shared by the security engine, the host and the radar webview. No vscode or DOM imports.

export type AdvisorySeverity = 'critical' | 'high' | 'medium' | 'low' | 'unknown';
export type MinimumSeverity = Exclude<AdvisorySeverity, 'unknown'>;

/** Versions affected on one release line: introduced <= v, and v < fixed (or v <= lastAffected). */
export interface AffectedRange {
  introduced: string;
  fixed?: string;
  lastAffected?: string;
}

export interface Cvss {
  score: number;
  version: string;
  vector: string;
  source: string;
}

/** A missing field means the sources did not state it. Nothing here is guessed. */
export interface Advisory {
  /** CVE id when there is one, otherwise the post slug. */
  id: string;
  cve?: string;
  title: string;
  /** ISO date. */
  published?: string;
  severity: AdvisorySeverity;
  cvss?: Cvss;
  affected: AffectedRange[];
  /** Release lines a source says are not affected. */
  unaffectedMajors: number[];
  description?: string;
  conditions?: string;
  consequences?: string;
  remediation?: string;
  /** Official pages only; the first is the main one. */
  references: string[];
  /** Set only on the local demonstration. */
  simulated?: boolean;
}

export type Applicability = 'affected' | 'potential' | 'not-affected' | 'unknown';

export interface Evidence {
  /** Where the version was found, e.g. ".nvmrc". */
  source: string;
  /** What it said. */
  value: string;
  /** "runtime" is the local Node.js; "project" is what the workspace declares. */
  kind: 'project' | 'runtime';
}

export interface Impact {
  status: Applicability;
  summary: string;
  evidence: (Evidence & { verdict: Applicability })[];
}
