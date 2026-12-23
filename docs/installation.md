# Installation

Install Node.js 22.13 or later, Git, and agy 1.6.3. Sign in using the agy CLI according to its own instructions. The helper uses that existing session.

```sh
npm install
npm run check
npm run build
claude mcp add --transport stdio --scope user agy-agent -- node /absolute/path/to/agy-helper-mcp/dist/index.js
```

Set `AGY_HELPER_AGY_PATH` if agy is outside PATH and the Windows local install location. The helper does not register itself; the command above is an operator action. Optional HTTP requires `AGY_HELPER_HTTP_TOKEN` and listens on loopback, port 39218 by default.
