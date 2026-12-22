import {execFileSync} from 'node:child_process';
import {readFileSync, mkdtempSync, rmSync, cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {lineCoverage} from './verify-pr-evidence.mjs';

// Resolve every checked-in module, including isolated branches outside core.
const files = execFileSync('git', ['ls-files', '-z'], {
	encoding: 'utf8',
	maxBuffer: 8 * 1024 * 1024,
})
	.split('\0')
	.filter(Boolean);
const configs = [
	'core/platform/tsconfig.foundation.json',
	'core/auth/tsconfig.json',
	...files.filter((file) => file.endsWith('/tsconfig.isolated.json')),
];
const roots = new Set(configs.slice(2).map(dirname));
const suites = files.filter(
	(file) =>
		/\.(test|spec)\.[cm]?[jt]sx?$/.test(file) &&
		(file.startsWith('core/') ||
			file.startsWith('scripts/ci/') ||
			roots.has(dirname(dirname(file))) ||
			roots.has(dirname(file))),
);
for (const required of [
	'core/platform/foundation.test.ts',
	'core/database/__tests__/feature_stores.test.ts',
	'core/database/__tests__/foundation_migrations.test.ts',
	'core/auth/remotion_auth_guard.test.ts',
	'scripts/ci/verify-pr-evidence.test.ts',
]) {
	if (!suites.includes(required))
		throw new Error('Required test missing: ' + required);
}
for (const name of files.filter((file) => file.endsWith('_isolated.test.ts'))) {
	if (!roots.has(dirname(dirname(name))) || !suites.includes(name))
		throw new Error('Isolated test has no configuration: ' + name);
}
for (const dir of roots) {
	if (
		!suites.some(
			(name) =>
				dirname(dirname(name)) === dir && name.endsWith('_isolated.test.ts'),
		)
	)
		throw new Error('Missing isolated tests in ' + dir);
}
function run(command, args) {
	execFileSync(command, args, {stdio: 'inherit'});
}
const out = mkdtempSync(join(tmpdir(), 'remotion-verify-'));
try {
	const report = join(out, 'tests.json');
	run('bunx', [
		'--no-install',
		'oxfmt',
		'--check',
		'core',
		'scripts/ci',
		'ci/main-rules.json',
		...Array.from(roots).filter((dir) => !dir.startsWith('core/')),
	]);
	for (const config of configs)
		run('bunx', ['--no-install', 'tsc', '--noEmit', '-p', config]);
	run('node', [
		'scripts/ci/run-tests-json.mjs',
		'--out',
		report,
		'--coverage-dir',
		out,
		...suites.map((file) => './' + file),
	]);
	run('node', ['scripts/ci/verify-pr-evidence.mjs', '--test-report', report]);
	const coverage = lineCoverage(readFileSync(join(out, 'lcov.info'), 'utf8'));
	console.log('Measured line coverage ' + coverage.toFixed(2) + '%');
	if (coverage < 85) throw new Error('Line coverage below the 85% threshold');
	run('bun', [
		'build',
		'core/platform/server.ts',
		'--target=bun',
		'--outdir',
		out,
		'--minify',
	]);
	cpSync('core/database/migrations', join(out, 'migrations'), {
		recursive: true,
	});
	run('bun', [join(out, 'server.js'), '--check']);
	console.log(
		'Verified ' +
			configs.length +
			' configurations and ' +
			suites.length +
			' suites.',
	);
} finally {
	rmSync(out, {recursive: true, force: true});
}
