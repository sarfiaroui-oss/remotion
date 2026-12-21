import {expect, test} from 'bun:test';
import {captionLines, captionPages} from '../src/production';
import {films, variants} from '../src/stories';

test('registers ten primary stories with unique file and Studio IDs', () => {
	expect(films).toHaveLength(10);
	expect(new Set(films.map(({id}) => id)).size).toBe(10);
	expect(films[5].id).toBe('06-taj-mahal-in-60-seconds');
	expect(variants.map(({width, height}) => width / height)).toEqual([
		16 / 9,
		1,
		4 / 5,
	]);
	expect(films.every(({scenes}) => scenes.length >= 5)).toBe(true);
});

test('caption exports preserve source text and aligned cue bounds', () => {
	const words = [
		{
			text: ' Taj',
			startMs: 280,
			endMs: 490,
			timestampMs: null,
			confidence: null,
		},
		{
			text: ' Mahal',
			startMs: 490,
			endMs: 830,
			timestampMs: null,
			confidence: null,
		},
		{
			text: ' Agra.',
			startMs: 1420,
			endMs: 1660,
			timestampMs: null,
			confidence: null,
		},
	];
	expect(captionPages(words).map(({text}) => text)).toEqual([
		'Taj Mahal',
		'Agra.',
	]);
	const lines = captionLines(words);
	expect(lines[0][0].startMs).toBe(280);
	expect(lines[0][1].endMs).toBe(830);
	expect(lines[1][0].text).toBe('Agra.');
});
