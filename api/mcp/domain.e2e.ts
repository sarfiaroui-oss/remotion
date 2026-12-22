import {browserProof} from '../../core/platform/domain-browser';
import {issuer} from './issuer-fixture';
import {sample} from './typed_mcp_server_tool_schema_contract_schema';
const {env, issue} = issuer();
await browserProof('R09-F12', env, 'EXECUTED', issue(sample), null);
