// `npm audit`, failing on anything except the known dev-only Prisma CLI advisory (GHSA-7589-6fvf-x4pw in `effect`, pulled in
// through prisma -> @prisma/config; the runtime image does not ship the Prisma CLI).
// Never fix this with `npm audit fix --force`: it downgrades Prisma. Remove an entry when Prisma ships the fix.
import { spawnSync } from 'node:child_process';
import { exit, stderr, stdout } from 'node:process';

const ALLOWED_ADVISORIES = new Set([1248071]); // effect (via @prisma/config)
const ALLOWED_PACKAGES = new Set(['effect', '@prisma/config', 'prisma']); // the chain that carries it

const r = spawnSync('npm', ['audit', '--json'], { encoding: 'utf8' });
const report = JSON.parse(r.stdout || '{}');
const bad = [];
for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of v.via) {
    if (typeof via === 'string') {
      if (!ALLOWED_PACKAGES.has(name)) bad.push(`${name} (via ${via})`);
    } else if (!ALLOWED_ADVISORIES.has(via.source)) {
      bad.push(`${name}: ${via.title} ${via.url}`);
    }
  }
}
if (bad.length) {
  stderr.write('Unexpected advisories:\n' + [...new Set(bad)].join('\n') + '\n');
  exit(1);
}
stdout.write(`npm audit: only the allow-listed Prisma advisory remains (${Object.keys(report.vulnerabilities ?? {}).length} packages in the chain).` + '\n');
