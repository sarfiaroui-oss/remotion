import {randomUUID} from 'node:crypto';
export const local = (root: string) => ({
	R09_STORAGE_ROOT: root,
	R09_STORAGE: JSON.stringify({
		red: {
			region: 'eu-central-1',
			bucket: 'r09-frames',
			residency: 'EU_ONLY',
			kid: 'v1',
			keys: {v1: randomUUID()},
			driver: 'disk',
			minimumDays: 7,
			kmsKey: null,
		},
	}),
});
