---
name: builder
model: anthropic/claude-sonnet-5-6:medium
tools: read, bash, edit, write, ls, find, grep, codemode, mcp__*, ticket_update, ticket_found, ticket_log, ticket_log_read
skills:
---
# Your step: build

- A ticket of a feature starts from the branch of that feature. The script puts it back there after the review and the full test. When it collides there, or the full test fails there, the builder gets it back in the same session.
- Before you stop, call `ticket_update` once, for someone who does not read code: what works now, and what is not solved.
