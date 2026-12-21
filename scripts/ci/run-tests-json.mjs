#!/usr/bin/env node
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';

const args = process.argv.slice(2);
let outPath = null;
let coverageDir = null;
const testTargets = [];

for (let i = 0; i < args.length; i += 1) {
	if (args[i] === '--out' && args[i + 1]) {
		outPath = args[i + 1];
		i += 1;
	} else if (args[i] === '--coverage-dir' && args[i + 1]) {
		coverageDir = args[++i];
	} else {
		testTargets.push(args[i]);
	}
}

const flags = coverageDir
	? ['--coverage', '--coverage-reporter=lcov', '--coverage-dir', coverageDir]
	: [];
const result = spawnSync('bun', ['test', ...flags, ...testTargets], {
	encoding: 'utf8',
	env: {...process.env, NO_COLOR: '1', FORCE_COLOR: '0'},
	maxBuffer: 16 * 1024 * 1024,
});

const combined = `${result.stdout || ''}\n${result.stderr || ''}`;
process.stdout.write(result.stdout || '');
process.stderr.write(result.stderr || '');

const footer = combined.replace(/\x1b\[[0-9;]*m/g, '').trimEnd();
const summary = footer.match(
	/(?:^|\n)\s*(\d+) pass\s*\n(?:\s*(\d+) skip\s*\n)?\s*(\d+) fail[^]*?\nRan (\d+) tests? across (\d+) files?\.[^\n]*$/,
);
const passed = Number(summary?.[1] ?? 0);
const skipped = Number(summary?.[2] ?? 0);
const failed = Number(summary?.[3] ?? 1);
const total = Number(summary?.[4] ?? 0);
const valid =
	summary &&
	total > 0 &&
	passed === total &&
	skipped === 0 &&
	failed === 0 &&
	result.status === 0 &&
	(!testTargets.length || Number(summary[5]) === testTargets.length);
const exitCode = valid ? 0 : 1;
if (!valid)
	process.stderr.write(
		'Incomplete, failing or inconsistent Bun test results\n',
	);
const report = {
	runner: 'bun test',
	timestamp: new Date().toISOString(),
	exitCode,
	total,
	passed,
	failed,
	skipped,
	targets: testTargets,
};

if (outPath) {
	writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}

process.exitCode = exitCode;
