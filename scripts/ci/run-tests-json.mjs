#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';

const args = process.argv.slice(2);
let outPath = null;
const testTargets = [];

for (let i = 0; i < args.length; i += 1) {
	if (args[i] === '--out' && args[i + 1]) {
		outPath = args[i + 1];
		i += 1;
	} else {
		testTargets.push(args[i]);
	}
}

const bunBin = process.env.BUN_BIN || 'bun';
const result = spawnSync(bunBin, ['test', ...testTargets], {
	encoding: 'utf8',
	env: process.env,
});

const combined = `${result.stdout || ''}\n${result.stderr || ''}`;
process.stdout.write(result.stdout || '');
process.stderr.write(result.stderr || '');

const passMatch = combined.match(/(\d+)\s+pass\b/);
const failMatch = combined.match(/(\d+)\s+fail\b/);
const skipMatch = combined.match(/(\d+)\s+skip\b/);

const passed = passMatch ? Number(passMatch[1]) : 0;
const failed = failMatch ? Number(failMatch[1]) : result.status === 0 ? 0 : 1;
const skipped = skipMatch ? Number(skipMatch[1]) : 0;
const total = passed + failed + skipped;

const report = {
	runner: 'bun test',
	timestamp: new Date().toISOString(),
	exitCode: result.status ?? 1,
	total,
	passed,
	failed,
	skipped,
	targets: testTargets,
};

if (outPath) {
	writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

process.exit(result.status ?? 1);
