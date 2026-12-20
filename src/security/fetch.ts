import * as https from 'https';

const HOSTS = new Set(['nodejs.org', 'raw.githubusercontent.com', 'services.nvd.nist.gov']);
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;

/** https module rather than fetch(), so VS Code's proxy settings apply. */
export function fetchText(url: string, redirects = 2): Promise<string> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== 'https:' || !HOSTS.has(target.hostname)) return reject(new Error(`refused to fetch ${target.host}`));
    const request = https.get(target, { headers: { 'user-agent': 'bug-buddy-vscode' } }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location && redirects > 0) {
        response.resume();
        clearTimeout(timer);
        return resolve(fetchText(new URL(response.headers.location, target).href, redirects - 1));
      }
      if (status !== 200) return void request.destroy(new Error(`HTTP ${status}`));
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) request.destroy(new Error('response too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks).toString('utf8'));
      });
      response.on('error', reject);
    });
    // A deadline for the whole request, not just for idle time.
    const timer = setTimeout(() => request.destroy(new Error('timed out')), TIMEOUT_MS);
    request.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}
