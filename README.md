# Agent Config Check

Check the Claude Code configuration files in your vault: `.mcp.json`, `.claude/settings.json` (hooks and permission rules), subagents and skills.

Many config mistakes fail silently. A hook under a misspelled event never fires, an MCP server with a wrong field never loads, a subagent without a description is never picked. This plugin finds those problems inside your vault and tells you why each one matters.

## What it checks

| File | Examples of findings |
| --- | --- |
| `.mcp.json` | Invalid JSON, a remote server with `url` but no `type`, missing `command`, environment variables written in a way that is not expanded, secrets pasted as plain text, servers nested at the wrong level. |
| `.claude/settings.json` and `settings.local.json` | Misspelled hook events (`PreTooluse`), a matcher on an event that ignores matchers, handlers outside a matcher group, a missing `type` or `command`, `timeout` given in milliseconds, permission rules that never match, `mcpServers` placed in settings. |
| `.claude/agents/**/*.md` | No frontmatter, a missing name or description, field names in the wrong case, tools listed as both allowed and disallowed, `bypassPermissions`, an empty system prompt. |
| `.claude/skills/**/SKILL.md` | Frontmatter mistakes, a missing or unreadable description, names that are not accepted. |
| Plugin folders | When `.claude-plugin/plugin.json` exists, its `agents/` and `skills/` folders are checked too. |

Every folder of your vault is treated as a possible project, so a vault holding several code projects is checked in one go. Hidden folders such as `.claude` are read directly from disk.

The rules follow the official Claude Code documentation on settings, hooks, MCP, subagents and skills (code.claude.com/docs).

## How to use

- Click the shield icon in the left ribbon, or run **Agent Config Check: Check agent config files in this vault** from the command palette.
- A window lists every config file found, with ERROR (the file or setting will not work), CHECK (likely a mistake) and INFO lines, and the line number where known.
- **Copy report** puts the full report on the clipboard, ready to paste into a note or an issue.

## Settings

- **Show passed checks**: also list OK lines, such as the number of permission rules read.

## Privacy

The plugin works fully offline. It makes no network requests, collects nothing, needs no account and is free. It only reads files; it never changes them.

## Build from source

`main.js` is built from `lib/` and `src/plugin.js` with `npm run build` (plain Node, no dependencies).

## Pro (optional, paid)
All checks are free and stay free. The **Agent File Check Pro** key (US$9, paid once, [get a key](https://machinebout.gumroad.com/l/agent-file-check-pro)) adds **Fix hook names** here: misspelled hook events (`PreTooluse` to `PreToolUse`) and lowercase tool names in matchers (`bash` to `Bash`) are corrected in `.claude/settings.json`, after a preview. The file is written only when the result is still valid JSON. The same key unlocks Sync agent files and Copy report as Markdown in the Agent File Check plugin, plus a Vault Kit of ready agent files.

Paste the key in Settings > Agent Config Check > License key and press Verify. That sends one request to Gumroad's license API (api.gumroad.com) with only the key; the checks themselves make no network requests.

## Install

From Obsidian: Settings, Community plugins, Browse, search for "Agent Config Check".

Manual: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/agent-config-check/`, then enable the plugin.

## Related

- Free plugin from the same author: [Agent File Check](https://community.obsidian.md/plugins/agent-file-check) checks CLAUDE.md and AGENTS.md imports.
- Paid, optional, from the same author: [Claude Code Team Guardrails](https://machinebout.gumroad.com/l/claude-code-team-guardrails), ready made settings.json permission rules and hooks for teams, already passing these checks. The plugin works fully without it.

Independent project, not made or endorsed by Anthropic or Obsidian.

## License

MIT

## Support

This plugin is free and stays free. If it saves you time, you can leave a tip of any amount here: https://machinebout.gumroad.com/l/support-obsidian-plugins . A tip unlocks nothing; it helps pay for fixes and new features.
