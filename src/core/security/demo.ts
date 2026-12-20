import type { Advisory } from './advisory.types';

/** A fixed local demonstration. It is never stored and never counts as a discovery. */
export const demoAdvisory = (): Advisory => ({
  id: 'DEMO-CVE-2026-143945',
  cve: 'CVE-2026-143945',
  title: 'Node.js JSON Parser Memory Corruption',
  published: '2026-12-17T00:00:00.000Z',
  severity: 'critical',
  affected: [
    { introduced: '26.0.0', fixed: '26.15.1' },
    { introduced: '27.0.0-0', fixed: '27.0.0-alpha.0.4.0' },
  ],
  unaffectedMajors: [22, 24],
  description: "A specially crafted, deeply nested malformed JSON document can trigger memory corruption in V8's JSON parser. This can result in denial of service and, under demonstrated exploitation conditions, remote code execution.",
  conditions: 'The application parses JSON an attacker controls. The demonstrated remote code execution needed further conditions; see the official advisory.',
  consequences: 'Denial of service (process crash). Remote code execution under demonstrated exploitation conditions.',
  remediation: 'Upgrade to a patched Node.js release, then restart every Node.js process.',
  references: ['https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability'],
  simulated: true,
});
