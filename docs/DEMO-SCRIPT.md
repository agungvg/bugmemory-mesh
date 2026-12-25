# Demo Video Script — BugMemory Mesh (2–3 min, English, captioned)

File: `docs/demo.mp4` · every frame is a real screen or real command output.

| # | Visual | Narration |
|---|---|---|
| 1 | Logo + title card | "BugMemory Mesh. No agent solves the same bug twice." |
| 2 | Web demo hero + stats | "Coding agents forget everything between sessions, so they re-explore the same dead-ends at full price. BugMemory Mesh gives triage, fixer and reviewer agents one shared incident memory, powered by Meko." |
| 3 | Search: token refresh 401 → dead-ends surface | "Before fixing, an agent searches shared memory. Watch what surfaces first: not just the incident, but the dead-ends. Retrying 401s made logouts worse. Extending token lifetime only hid the race. The agent learns both failures before writing a line of code." |
| 4 | Terminal: `npm run demo` bench table | "And it is measured, not asserted. The whole incident history is five thousand eight hundred forty-eight tokens. The retrieved slice is about four hundred sixty. That is ninety-two point one percent average token savings, with the relevant dead-end recalled in the top three, eight times out of eight." |
| 5 | Terminal: promotion gate | "Memory becomes knowledge through a gate. Agents record privately, request promotion, and a reviewer agent approves. The author cannot approve their own memory. That is enforced in code, and covered by tests." |
| 6 | Audit trail output | "Every step lands in an audit trail, so why did the agent do that is a two-minute lookup, not archaeology. Secrets and personal data are redacted before anything is written." |
| 7 | Surfaces: CLI / MCP / REST + mode badge | "One memory, every interface: a CLI, an MCP server with eight tools for coding agents, a REST API, and this web demo. Without a Meko key it runs locally and says so. Set the key, and writes mirror to your Meko datapack in the cloud." |
| 8 | Closing card: repo + tagline | "Postmortems humans forget, agents re-live. BugMemory Mesh makes the mesh remember. Dead-ends first." |

## Reproduce the demo live

```bash
npm install
npm run demo     # recall + bench + promotion gate + audit (offline)
npm start        # web demo + REST API on :4173
npm test         # 8/8
```
