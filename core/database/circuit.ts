import type {Database} from 'bun:sqlite';

type State = {
	failures: string;
	open_until: number | null;
	probe_until: number | null;
};

// One database-backed circuit per provider and tenant. Only a single caller
// can claim the recovery request after the cooldown.
export class ProviderCircuit {
	constructor(
		private readonly db: Database,
		private readonly dependency: string,
		private readonly threshold = 5,
		private readonly windowMs = 30000,
		private readonly cooldownMs = 30000,
	) {
		if (
			!dependency.trim() ||
			![threshold, windowMs, cooldownMs].every(
				(x) => Number.isSafeInteger(x) && x > 0,
			)
		)
			throw new RangeError('Invalid circuit policy');
	}
	private read(tenant: string) {
		return this.db
			.query<State, [string, string]>(
				'SELECT failures,open_until,probe_until FROM remotion_circuit_state WHERE tenant_id=? AND dependency=?',
			)
			.get(tenant, this.dependency);
	}
	acquire(tenant: string, now = Date.now()): 'closed' | 'open' | 'probe' {
		return this.db
			.transaction((): 'closed' | 'open' | 'probe' => {
				const row = this.read(tenant);
				if (!row || row.open_until === null) return 'closed';
				if (row.open_until > now || (row.probe_until ?? 0) > now) return 'open';
				this.db
					.query(
						'UPDATE remotion_circuit_state SET probe_until=? WHERE tenant_id=? AND dependency=?',
					)
					.run(now + this.cooldownMs, tenant, this.dependency);
				return 'probe';
			})
			.immediate();
	}
	failure(tenant: string, now = Date.now()) {
		this.db
			.transaction(() => {
				const row = this.read(tenant);
				const times = (JSON.parse(row?.failures ?? '[]') as number[]).filter(
					(t) => t > now - this.windowMs,
				);
				times.push(now);
				const until =
					row?.open_until != null || times.length >= this.threshold
						? now + this.cooldownMs
						: null;
				this.db
					.query(`INSERT INTO remotion_circuit_state(tenant_id,dependency,failures,open_until,probe_until) VALUES(?,?,?,?,NULL)
 ON CONFLICT(tenant_id,dependency) DO UPDATE SET failures=excluded.failures,open_until=excluded.open_until,probe_until=NULL`)
					.run(
						tenant,
						this.dependency,
						JSON.stringify(times.slice(-this.threshold)),
						until,
					);
			})
			.immediate();
	}
	success(tenant: string, probeStartedAt: number) {
		this.db
			.query(
				'DELETE FROM remotion_circuit_state WHERE tenant_id=? AND dependency=? AND probe_until=?',
			)
			.run(tenant, this.dependency, probeStartedAt + this.cooldownMs);
	}
}
