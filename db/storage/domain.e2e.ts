import {tmpdir} from 'node:os';
import {browserProof} from '../../core/platform/domain-browser';
import {local} from './local-env';
await browserProof('R09-F17', local(tmpdir()), 'BACKING_UP', null, null);
