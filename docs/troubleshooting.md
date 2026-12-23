# Troubleshooting

| Symptom | Check |
| --- | --- |
| `PROVIDER_UNAVAILABLE` | Run `agy --version`; set `AGY_HELPER_AGY_PATH` if needed. |
| `AUTH_REQUIRED` | Sign in using the agy CLI, then retry. |
| `RATE_LIMITED` | Check `agy usage --json` and wait for quota to reset. The scheduler does not retry rate limits in a loop. |
| `TIMEOUT` | The agy print timeout or task timeout ended the run. Inspect any partial changes. |
| `POLICY_VIOLATION` | A headless action was denied. Check the requested mode and session or global allow rules. |
| Usage `unknown` | `agy usage --json` was unavailable or did not return quota buckets. API-key login may not expose it. |
