import {randomUUID} from 'node:crypto';
import {browserProof} from '../platform/domain-browser';
import {pools} from './test-pools';
await browserProof(
	'R09-F01',
	pools('http://127.0.0.1:3001', randomUUID()),
	'QUEUED',
	null,
	null,
);
