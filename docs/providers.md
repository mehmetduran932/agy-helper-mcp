# Provider

`agy-cli` is the sole provider. The helper runs `agy` in headless stream JSON mode with the prompt on stdin. It reads the conversation ID from `init` and `result` events, maps tool events and usage, and treats denied actions as task failures. Cancellation kills the process tree. The task scheduler still coordinates concurrency, dependencies, and workspace write locks.

The executable is selected from `AGY_HELPER_AGY_PATH`, then PATH, then `%LOCALAPPDATA%\agy\bin\agy.exe` on Windows. `agy --version` supplies the health probe. `agy models` supplies model IDs; `agy usage --json` supplies official quota buckets. The helper does not estimate quota when that command is unavailable.

Only headless approval policy `never` is supported. Additional writable directories cannot be granted. Read-only and write mode settings are described in [security](security.md).
