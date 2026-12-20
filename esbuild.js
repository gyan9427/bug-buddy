const path = require('path');
const fs = require('fs');
const esbuild = require('esbuild');

const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production');
const tests = process.argv.includes('--tests');
const shared = { bundle: true, sourcemap: !production, minify: production, logLevel: 'warning' };
const node = { ...shared, platform: 'node', format: 'cjs', external: ['vscode'] };

const configs = tests
  ? [{
      ...node,
      packages: 'external',
      entryPoints: [
        ...fs.readdirSync('test/unit').map((f) => `test/unit/${f}`),
        'test/integration/runTest.ts',
        'test/integration/suite.ts',
        'test/integration/buggy.ts',
        'test/integration/security.ts',
      ],
      outdir: 'dist-test',
      outbase: 'test',
    }]
  : [
      { ...node, entryPoints: ['src/extension.ts'], outfile: 'dist/extension.js' },
      {
        ...shared,
        entryPoints: { main: 'media/main.ts', 'security/security-panel': 'media/security/panel.ts' },
        outdir: 'media',
        platform: 'browser',
        format: 'iife',
        // Resolve gsap by path: a Yarn PnP manifest in any parent folder would
        // otherwise take over resolution and fail the build.
        alias: { gsap: path.join(__dirname, 'node_modules', 'gsap', 'index.js') },
      },
    ];

(async () => {
  const contexts = await Promise.all(configs.map((c) => esbuild.context(c)));
  if (watch) {
    await Promise.all(contexts.map((c) => c.watch()));
    return;
  }
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.dispose()));
})().catch(() => process.exit(1));
