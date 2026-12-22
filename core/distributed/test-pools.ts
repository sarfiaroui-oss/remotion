export function pools(url: string, key: string) {
	const pool = {
		url,
		key,
		kid: 'rotating',
		armHourlyMicroUsd: 72000,
		spotHourlyMicroUsd: 360000,
	};
	return {
		R09_LOCAL_WORKERS: '1',
		R09_FARM_POOLS: JSON.stringify({
			'aws_lambda:us-east-1': pool,
			'gcp_cloudrun:us-east-1': pool,
		}),
	};
}
