#!/usr/bin/env node
import {readFileSync} from 'node:fs';

const REQUIRED_PR_SECTIONS = [
	'## Summary',
	'## Acceptance Evidence',
	'## Negative-Case / Before-Fix Proof',
	'## Exact Commands & Results',
	'## Verification Checklist',
];

const MASTER_TRACKER_NUMBERS = new Set(['1', '2']);

const FORBIDDEN_DIFF_PATTERNS = [
	{
		code: 'FORBIDDEN_SKIP_OR_ONLY',
		regex: /\b(?:it|test|describe)\.(?:skip|only)\s*\(/,
		message: 'Added test skip/only call detected in diff',
	},
	{
		code: 'FORBIDDEN_CONTINUE_ON_ERROR',
		regex: /continue-on-error\s*:\s*true/i,
		message: 'continue-on-error: true detected in workflow diff',
	},
	{
		code: 'FORBIDDEN_TODO_FIXME',
		regex: /\b(?:TODO|FIXME)\b/,
		message: 'Unresolved TODO/FIXME detected in added lines',
	},
	{
		code: 'FORBIDDEN_SPOOFABLE_HEADER',
		regex:
			/(?:headers\.get|req\.headers)\s*[\(\[]\s*['"`](?:x-actor-roles|x-actor-permissions|x-tenant-id|x-actor-id)['"`]/i,
		message:
			'Spoofable raw identity/role header read directly in API handler; use centralized server-side auth guard',
	},
	{
		code: 'FORBIDDEN_WEAK_HASH',
		regex:
			/(?:fnv1a|2166136261|16777619|createHash\s*\(\s*['"`]md5['"`]\s*\))/i,
		message:
			'Non-cryptographic placeholder hash (FNV-1a/MD5) detected in added source',
	},
];

// Use executable lines as weights. Averaging per-file percentages would give
// a one-line module the same influence as the entire persistence layer.
export function lineCoverage(lcov) {
	const seen = new Set();
	let hit = 0,
		total = 0;
	const records = lcov.trim().split(/^end_of_record\r?$/m);
	if (records.pop().trim()) throw new Error('Incomplete coverage file');
	for (const row of records) {
		const field = (name) => {
			const matches = row
				.split(/\r?\n/)
				.filter((l) => l.startsWith(name + ':'));
			if (matches.length !== 1)
				throw new Error('Expected one coverage field ' + name);
			return matches[0].slice(name.length + 1);
		};
		const file = field('SF');
		const lines = field('LF'),
			covered = field('LH');
		if (
			!file ||
			seen.has(file) ||
			!/^\d+$/.test(lines) ||
			!/^\d+$/.test(covered) ||
			Number(covered) > Number(lines)
		)
			throw new Error('Invalid coverage counters or source');
		seen.add(file);
		hit += Number(covered);
		total += Number(lines);
	}
	if (!total || !Number.isSafeInteger(total))
		throw new Error('No usable line coverage');
	return (hit * 100) / total;
}

export function validatePrBody(body) {
	const errors = [];
	if (typeof body !== 'string' || body.trim().length === 0) {
		return ['PR body is empty'];
	}

	for (const section of REQUIRED_PR_SECTIONS) {
		if (!body.split(/\r?\n/).some((line) => line.trim() === section)) {
			errors.push(`Missing required PR template section: ${section}`);
		}
	}

	const autoCloseRegex =
		/\b(?:close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved)\s+#(\d+)\b/gi;
	let match;
	while ((match = autoCloseRegex.exec(body)) !== null) {
		if (MASTER_TRACKER_NUMBERS.has(match[1])) {
			errors.push(
				`Forbidden auto-close keyword targeting master tracker #${match[1]} ("${match[0]}"); use "Part of #${match[1]}"`,
			);
		}
	}

	if (!/^\s*[-*]\s+\[x\]\s+\S/im.test(body))
		errors.push('Missing verified checklist evidence');
	const uncheckedMatches = body.match(/^\s*[-*]\s*\[\s\]\s+.+$/gm);
	if (uncheckedMatches && uncheckedMatches.length > 0) {
		errors.push(
			`Found ${uncheckedMatches.length} unchecked checklist item(s) in PR body`,
		);
	}

	const negIdx = body.indexOf('## Negative-Case / Before-Fix Proof');
	if (negIdx !== -1) {
		const rest = body.slice(
			negIdx + '## Negative-Case / Before-Fix Proof'.length,
		);
		const nextHeader = rest.search(/\n##\s+/);
		const negContent = (
			nextHeader === -1 ? rest : rest.slice(0, nextHeader)
		).trim();
		if (negContent.length < 20) {
			errors.push(
				'Negative-Case / Before-Fix Proof section must contain concrete verification details',
			);
		}
	}

	return errors;
}

export function validateDiff(diffText) {
	const errors = [];
	if (typeof diffText !== 'string') {
		return ['Diff input is invalid'];
	}

	let currentFile = '';
	const lines = diffText.split('\n');
	for (const line of lines) {
		if (line.startsWith('+++ b/')) {
			currentFile = line.slice(6).trim();
			continue;
		}
		if (!line.startsWith('+') || line.startsWith('+++')) {
			continue;
		}
		// Skip scanning the validator's own regex definitions and docs/incidents
		if (
			currentFile === 'scripts/ci/verify-pr-evidence.mjs' ||
			currentFile === 'scripts/ci/verify-pr-evidence.test.ts' ||
			currentFile.startsWith('docs/engineering/') ||
			currentFile.endsWith('.md')
		) {
			continue;
		}

		const addedContent = line.slice(1);
		for (const rule of FORBIDDEN_DIFF_PATTERNS) {
			if (
				rule.code === 'FORBIDDEN_SPOOFABLE_HEADER' &&
				(currentFile.includes('.test.') || currentFile.includes('__tests__'))
			) {
				continue;
			}
			if (rule.regex.test(addedContent)) {
				errors.push(`[${rule.code}] ${currentFile}: ${rule.message}`);
			}
		}
	}

	return errors;
}

export function validateTestReport(report) {
	const errors = [];
	if (report === null || typeof report !== 'object') {
		return ['Test report JSON must be an object'];
	}

	const {total, passed, failed, skipped} = report;
	if (
		![total, passed, failed, skipped].every(
			(n) => Number.isSafeInteger(n) && n >= 0,
		)
	) {
		return ['All test counts must be nonnegative integers'];
	}
	if ('exitCode' in report && report.exitCode !== 0)
		errors.push('Test process did not exit successfully');
	if (total !== passed + failed + skipped)
		errors.push('Inconsistent total test count');
	if (!Number.isFinite(total) || total <= 0) {
		errors.push(`Test report has 0 total tests (total=${report.total})`);
	}
	if (!Number.isFinite(failed) || failed > 0) {
		errors.push(`Test report contains ${failed} failing test(s)`);
	}
	if (!Number.isFinite(skipped) || skipped > 0) {
		errors.push(`Test report contains ${skipped} skipped test(s)`);
	}
	if (passed !== total) {
		errors.push(`Passed tests (${passed}) do not equal total tests (${total})`);
	}

	return errors;
}

function parseArgs(argv) {
	const args = {prBody: null, diff: null, testReport: null};
	for (let i = 0; i < argv.length; i += 1) {
		const flag = argv[i];
		const value = argv[i + 1] ?? null;
		if (flag === '--pr-body' && value !== null) {
			args.prBody = value;
			i += 1;
		} else if (flag === '--diff' && value !== null) {
			args.diff = value;
			i += 1;
		} else if (flag === '--test-report' && value !== null) {
			args.testReport = value;
			i += 1;
		}
	}
	return args;
}

const isMain =
	typeof process !== 'undefined' &&
	process.argv[1] &&
	process.argv[1].endsWith('verify-pr-evidence.mjs');

if (isMain) {
	const args = parseArgs(process.argv.slice(2));
	const allErrors = [];
	let checkedAny = false;

	if (args.prBody !== null) {
		checkedAny = true;
		allErrors.push(...validatePrBody(readFileSync(args.prBody, 'utf8')));
	}
	if (args.diff !== null) {
		checkedAny = true;
		allErrors.push(...validateDiff(readFileSync(args.diff, 'utf8')));
	}
	if (args.testReport !== null) {
		checkedAny = true;
		try {
			const parsed = JSON.parse(readFileSync(args.testReport, 'utf8'));
			allErrors.push(...validateTestReport(parsed));
		} catch (err) {
			allErrors.push(
				`Failed to parse test report JSON: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}

	if (!checkedAny) {
		allErrors.push(
			'No verification inputs provided; pass --pr-body, --diff, and/or --test-report',
		);
	}

	if (allErrors.length > 0) {
		process.stderr.write(
			`${JSON.stringify({status: 'FAILED', errors: allErrors}, null, 2)}\n`,
		);
		process.exit(1);
	}

	process.stdout.write(
		`${JSON.stringify({status: 'PASSED', errors: []}, null, 2)}\n`,
	);
	process.exit(0);
}
