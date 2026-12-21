import {describe, expect, test} from 'bun:test';
import {
	lineCoverage,
	validateDiff,
	validatePrBody,
	validateTestReport,
} from './verify-pr-evidence.mjs';

const VALID_PR_BODY = `
## Summary
Implements Batch 1 production features. Part of #1 (R09-F01..R09-F05).

## Acceptance Evidence
| Requirement | Status |
| --- | --- |
| Layer 1 SQL | PASS |

## Negative-Case / Before-Fix Proof
Verified 401 on spoofed identity headers, 403 on cross-tenant access, 409 on optimistic version conflict, and 429 on token-bucket exhaustion.

## Exact Commands & Results
- bun test: 100% pass

## Verification Checklist
- [x] Formatter passed
- [x] Strict typecheck passed
- [x] Positive and negative tests passed
`;

describe('verify-pr-evidence.mjs', () => {
	test('accepts a complete, compliant PR body with Part of #1', () => {
		expect(validatePrBody(VALID_PR_BODY)).toEqual([]);
	});

	test('rejects missing PR template sections', () => {
		const errs = validatePrBody('## Summary\nShort text');
		expect(errs.length).toBeGreaterThan(0);
		expect(errs.some((e) => e.includes('Acceptance Evidence'))).toBe(true);
	});

	test('rejects auto-close keywords targeting master trackers #1 or #2', () => {
		const bad1 = VALID_PR_BODY.replace('Part of #1', 'Closes #1');
		const bad2 = VALID_PR_BODY.replace('Part of #1', 'Fixes #2');
		expect(
			validatePrBody(bad1).some((e) => e.includes('master tracker #1')),
		).toBe(true);
		expect(
			validatePrBody(bad2).some((e) => e.includes('master tracker #2')),
		).toBe(true);
	});

	test('rejects unchecked checklist items', () => {
		const bad = VALID_PR_BODY.replace('- [x] Formatter', '- [ ] Formatter');
		expect(
			validatePrBody(bad).some((e) => e.includes('unchecked checklist')),
		).toBe(true);
	});

	test('rejects empty Negative-Case / Before-Fix Proof section', () => {
		const bad = VALID_PR_BODY.replace(
			'Verified 401 on spoofed identity headers, 403 on cross-tenant access, 409 on optimistic version conflict, and 429 on token-bucket exhaustion.',
			'n/a',
		);
		expect(validatePrBody(bad).some((e) => e.includes('Negative-Case'))).toBe(
			true,
		);
	});

	test('accepts clean source diff', () => {
		const cleanDiff = [
			'+++ b/core/example/handler.ts',
			'+import {createHash} from "node:crypto";',
			'+export const digest = (s: string) => createHash("sha256").update(s).digest("hex");',
		].join('\n');
		expect(validateDiff(cleanDiff)).toEqual([]);
	});

	test('rejects test.skip, continue-on-error, TODO, spoofable headers, and FNV-1a/MD5 in diff', () => {
		const badDiff = [
			'+++ b/core/api/route.ts',
			'+const t = request.headers.get("x-actor-roles");',
			'+const h = createHash("md5").update("x").digest("hex");',
			'+// TODO: finish auth later',
			'+++ b/core/api/route.test.ts',
			'+test.skip("broken", () => {});',
			'+++ b/.github/workflows/ci.yml',
			'+    continue-on-error: true',
		].join('\n');
		const errs = validateDiff(badDiff);
		expect(errs.some((e) => e.includes('FORBIDDEN_SPOOFABLE_HEADER'))).toBe(
			true,
		);
		expect(errs.some((e) => e.includes('FORBIDDEN_WEAK_HASH'))).toBe(true);
		expect(errs.some((e) => e.includes('FORBIDDEN_TODO_FIXME'))).toBe(true);
		expect(errs.some((e) => e.includes('FORBIDDEN_SKIP_OR_ONLY'))).toBe(true);
		expect(errs.some((e) => e.includes('FORBIDDEN_CONTINUE_ON_ERROR'))).toBe(
			true,
		);
	});

	test('accepts valid JSON test report and rejects 0 tests, failures, or skips', () => {
		expect(
			validateTestReport({total: 10, passed: 10, failed: 0, skipped: 0}),
		).toEqual([]);
		expect(
			validateTestReport({total: 0, passed: 0, failed: 0, skipped: 0}).length,
		).toBeGreaterThan(0);
		expect(
			validateTestReport({total: 10, passed: 9, failed: 1, skipped: 0}).length,
		).toBeGreaterThan(0);
		expect(
			validateTestReport({total: 10, passed: 9, failed: 0, skipped: 1}).length,
		).toBeGreaterThan(0);
	});
});

test('rejects missing, coerced, negative and inconsistent evidence', () => {
	const ok = {passed: 2, failed: 0, skipped: 0, total: 2};
	for (const bad of [
		{passed: 2, total: 2},
		{...ok, failed: -1},
		{...ok, total: '2'},
		{...ok, passed: 1.5, total: 1.5},
		{...ok, exitCode: 1},
	]) {
		expect(validateTestReport(bad).length).toBeGreaterThan(0);
	}
	expect(
		validatePrBody(VALID_PR_BODY.replaceAll('[x]', '')).length,
	).toBeGreaterThan(0);
	expect(
		validatePrBody(VALID_PR_BODY.replace('## Summary', '### Summary')).length,
	).toBeGreaterThan(0);
});

test('weights the coverage threshold by executable lines and rejects missing or contradictory evidence', () => {
	const row = (file: string, lines: number, hit: number) =>
		'SF:' + file + '\nLF:' + lines + '\nLH:' + hit + '\nend_of_record\n';
	expect(lineCoverage(row('large', 95, 80) + row('small', 5, 5))).toBe(85);
	expect(lineCoverage(row('large', 99, 83) + row('small', 1, 1))).toBeLessThan(
		85,
	);
	for (const invalid of [
		'',
		row('a', 1, 1) + row('a', 1, 1),
		row('b', 3, 4),
		row('c', -1, 0),
		row('d', 0, 0),
		'SF:e\nLF:12\nLH:10',
		'SF:e\nLH:10\nend_of_record',
	]) {
		expect(() => lineCoverage(invalid)).toThrow();
	}
});
