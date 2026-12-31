"use strict";
// Agent Config Check. Built by build.js from lib/ and src/plugin.js. Source: https://github.com/machinebout/agent-config-check
const __defs = {};
const __cache = {};
function __req(name) {
  if (!__cache[name]) {
    const module = { exports: {} };
    __defs[name](module, module.exports);
    __cache[name] = module.exports;
  }
  return __cache[name];
}

// ---- lib/agent.js ----
__defs["agent"] = function (module, exports) {
"use strict";
// Checks a Claude Code subagent file (.claude/agents/<name>.md). No dependencies.
// The frontmatter reader is deliberately small: it reads top-level "key: value" lines, quoted strings, block
// scalars and simple lists. Anything it cannot read is reported as "not read", never as an error.

var FIELDS = ["name", "description", "tools", "disallowedTools", "model", "permissionMode", "maxTurns", "skills",
  "memory", "background", "isolation", "omitClaudeMd", "effort", "color", "hooks", "mcpServers"];
var REMOVED = ["AskUserQuestion", "EnterPlanMode", "ExitPlanMode"];
var PLUGIN_IGNORED = ["hooks", "mcpServers", "permissionMode"];

function norm(k) { return k.toLowerCase().replace(/[_-]/g, ""); }

function unquote(s) {
  if (s.length >= 2 && s.charAt(0) === '"' && s.charAt(s.length - 1) === '"') {
    var o = "", t = s.slice(1, -1);
    for (var i = 0; i < t.length; i++) {
      var c = t.charAt(i);
      if (c === "\\" && i + 1 < t.length) { var d = t.charAt(++i); o += d === "n" ? "\n" : d === "t" ? "\t" : d; }
      else o += c;
    }
    return o;
  }
  if (s.length >= 2 && s.charAt(0) === "'" && s.charAt(s.length - 1) === "'") return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

function frontmatter(text) {
  var t = String(text || "");
  if (t.charCodeAt(0) === 65279) t = t.slice(1);
  var L = t.split(/\r?\n/);
  if (L[0].trim() !== "---") return {error: "none"};
  var end = -1, i;
  for (i = 1; i < L.length; i++) { if (L[i].trim() === "---") { end = i; break; } }
  if (end < 0) return {error: "unclosed"};
  var fields = {}, order = [], unread = [], cur = null;
  for (i = 1; i < end; i++) {
    var line = L[i];
    if (/^\s*(#.*)?$/.test(line)) continue;
    var m = /^([A-Za-z_][A-Za-z0-9_-]*):(?:[ \t]+(.*))?$/.exec(line);
    if (m) {
      var rest = (m[2] || "").trim();
      cur = {key: m[1], line: i + 1, kind: "plain", value: "", items: null, sub: []};
      if (!rest) cur.kind = "nested";
      else if (rest.charAt(0) === "|" || rest.charAt(0) === ">") cur.kind = "block";
      else if (rest.charAt(0) === '"' || rest.charAt(0) === "'") {
        var q = rest.charAt(0), closed = rest.length >= 2 && rest.charAt(rest.length - 1) === q;
        if (closed) cur.value = unquote(rest); else { cur.kind = "unread"; unread.push(m[1]); }
      }
      else if (rest.charAt(0) === "[") {
        if (rest.charAt(rest.length - 1) === "]") {
          cur.kind = "list";
          cur.items = rest.slice(1, -1).split(",").map(function (x) { return unquote(x.trim()); }).filter(function (x) { return x; });
        } else { cur.kind = "unread"; unread.push(m[1]); }
      }
      else if (rest.charAt(0) === "{") { cur.kind = "unread"; unread.push(m[1]); }
      else cur.value = rest.replace(/\s+#.*$/, "").trim();
      fields[m[1]] = cur; order.push(m[1]);
    } else if (cur && /^(\s+|- )/.test(line)) {
      cur.sub.push(line);
    } else {
      unread.push("line " + (i + 1));
    }
  }
  order.forEach(function (k) {
    var f = fields[k];
    if (f.kind === "block") f.value = f.sub.map(function (x) { return x.trim(); }).join(" ").trim();
    if (f.kind === "nested" && !f.sub.length) { f.kind = "plain"; f.value = ""; }
    if (f.kind === "nested") {
      var dash = f.sub.filter(function (x) { return /^\s*- /.test(x); });
      if (dash.length && dash.length === f.sub.length) { f.kind = "list"; f.items = dash.map(function (x) { return unquote(x.replace(/^\s*- /, "").trim()); }); }
    }
  });
  return {fields: fields, order: order, unread: unread, bodyLine: end + 2, body: L.slice(end + 1).join("\n")};
}

function listOf(f) {
  if (!f) return [];
  if (f.kind === "list") return f.items;
  if (f.kind === "plain") return f.value.split(",").map(function (x) { return x.trim(); }).filter(function (x) { return x; });
  return [];
}

// opts.plugin: the file belongs to a plugin's agents/ folder
function check(text, opts) {
  var n = [], plugin = !!(opts && opts.plugin);
  function add(level, code, t, line) { n.push({level: level, code: code, text: t, line: line || 1}); }
  var fm = frontmatter(text);
  if (fm.error === "none") { add("bad", "no-frontmatter", "The file does not start with a YAML frontmatter block between --- lines. A subagent needs one with name and description."); return n; }
  if (fm.error === "unclosed") { add("bad", "frontmatter-unclosed", "The frontmatter block is opened with --- but never closed."); return n; }
  var F = fm.fields;
  fm.order.forEach(function (k) {
    if (FIELDS.indexOf(k) >= 0) return;
    var hit = FIELDS.filter(function (x) { return norm(x) === norm(k); })[0];
    if (hit) add("warn", "field-case", "\"" + k + "\" should be written \"" + hit + "\". Claude Code ignores a field it does not recognise without reporting an error.", F[k].line);
  });
  var nameF = F.name, descF = F.description;
  if (!nameF || (nameF.kind === "plain" && !nameF.value)) add("bad", "name-empty", "A name is required.", nameF ? nameF.line : 1);
  else if (nameF.kind === "plain") {
    var name = nameF.value;
    if (name.indexOf(":") >= 0) add("bad", "name-colon", "The name contains a colon. Colons are reserved for plugin agents, and Claude Code skips the file.", nameF.line);
    if (name.charAt(0) === "-") add("bad", "name-dash", "The name starts with a hyphen. Claude Code skips the file.", nameF.line);
    if (name.length > 256) add("bad", "name-long", "The name is " + name.length + " characters. The limit is 256, and Claude Code skips the file.", nameF.line);
  }
  if (!descF || ((descF.kind === "plain" || descF.kind === "block") && !descF.value)) add("bad", "desc-empty", "A description is required. Claude reads it to decide when to hand work to this subagent.", descF ? descF.line : 1);
  var tools = listOf(F.tools), dis = listOf(F.disallowedTools);
  var removed = tools.filter(function (t) { return REMOVED.indexOf(t) >= 0; });
  if (removed.length) add("warn", "tools-removed", removed.join(", ") + ": removed from every subagent even when listed.", F.tools.line);
  var both = tools.filter(function (t) { return dis.indexOf(t) >= 0; });
  if (both.length) add("warn", "tools-both", both.join(", ") + ": listed under tools and under disallowedTools. The tool is removed.", F.tools.line);
  if (plugin) {
    var ign = PLUGIN_IGNORED.filter(function (k) { return F[k]; });
    if (ign.length) add("warn", "plugin-ignored", ign.join(", ") + ": ignored when a subagent is loaded from a plugin. To use it, copy the file into .claude/agents/ or ~/.claude/agents/.", F[ign[0]].line);
  }
  if (F.permissionMode && F.permissionMode.value === "bypassPermissions") add("warn", "bypass", "bypassPermissions lets this subagent act without asking. Use it only where that is safe, and give it a short tools list.", F.permissionMode.line);
  if (!fm.body.trim()) add("warn", "body-empty", "There is no system prompt after the frontmatter. The body is all the subagent knows about its job.", fm.bodyLine);
  if (fm.unread.length) add("ok", "not-read", "Not read by this tool (left unchecked): " + fm.unread.join(", ") + ".");
  if (!n.some(function (x) { return x.level !== "ok"; })) add("ok", "clean", "No problems found by these checks.");
  return n;
}

module.exports = { check: check, frontmatter: frontmatter };
};

// ---- lib/hooks.js ----
__defs["hooks"] = function (module, exports) {
// Hook checks for .claude/settings.json (same rules as the VS Code extension).
// Sources: code.claude.com/docs/en/hooks.md ("Configuration": three levels of nesting; event list; matcher table)
// and debug-your-config.md ("Check hooks", "Check common causes"), read 19 and 20 December 2026.
"use strict";

var HOOK_EVENTS = ["SessionStart", "Setup", "UserPromptSubmit", "UserPromptExpansion", "PreSkillShellCommand", "PreToolUse",
  "PermissionRequest", "PermissionDenied", "PostToolUse", "PostToolUseFailure", "PostToolBatch", "Notification",
  "MessageDisplay", "SubagentStart", "SubagentStop", "TaskCreated", "TaskCompleted", "Stop", "StopFailure", "Interrupt",
  "TeammateIdle", "InstructionsLoaded", "ConfigChange", "CwdChanged", "DirectoryAdded", "FileChanged", "WorktreeCreate",
  "WorktreeRemove", "PreCompact", "PostCompact", "PreModelSwitch", "PostModelSwitch", "Elicitation", "ElicitationResult",
  "SessionEnd"];
var TOOL_NAMES = ["Bash", "Edit", "Write", "Read", "Glob", "Grep", "WebFetch", "WebSearch", "NotebookEdit", "Agent", "Task", "MultiEdit", "PowerShell"];
var STOPS_FILE = ["PreToolUse", "PermissionRequest", "PreSkillShellCommand"];
// hooks.md matcher table: "no matcher support, always fires on every occurrence"; a matcher there "is silently ignored".
var NO_MATCHER = ["CwdChanged", "UserPromptSubmit", "PostToolBatch", "Stop", "TeammateIdle", "TaskCreated", "TaskCompleted",
  "WorktreeCreate", "WorktreeRemove", "MessageDisplay"];

// hooks.md common fields: "timeout": "Seconds before canceling" (command hooks default to 600 seconds).
// hooks.md common fields: "if" is "Only evaluated on" these events; "On other events, a hook with if set doesn't run".
var IF_EVENTS = ["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "PermissionDenied", "PreSkillShellCommand"];
var TYPES = ["command", "http", "mcp_tool", "prompt", "agent"];
function lineOfValue(text, key, val) {
  return nthLine(text, new RegExp("\"" + key + "\"\\s*:\\s*" + escRe(JSON.stringify(val))), 0);
}
function handlerFindings(ev, entry, text, add) {
  entry.hooks.forEach(function (h) {
    if (!h || typeof h !== "object" || Array.isArray(h)) return;
    var evLine = nthLine(text, new RegExp("\"" + escRe(ev) + "\"\\s*:"), 0);
    if (h.type === undefined) {
      add("bad", "handler-type", evLine, "A " + ev + " hook handler has no \"type\". It must be one of " + TYPES.join(", ") + ".");
    } else if (TYPES.indexOf(h.type) < 0) {
      add("bad", "handler-type", lineOfValue(text, "type", h.type), "\"type\": " + JSON.stringify(h.type) + " is not a hook type. It must be one of " + TYPES.join(", ") + ".");
    }
    // hooks.md command hook fields: command is required; http hook fields: url is required.
    if (h.type === "command" && typeof h.command !== "string") {
      add("bad", "handler-missing", evLine, "A " + ev + " command hook has no \"command\" string, which is required.");
    }
    if (h.type === "http" && typeof h.url !== "string") {
      add("bad", "handler-missing", evLine, "A " + ev + " http hook has no \"url\" string, which is required.");
    }
    // hooks.md exec form note: with args, a bare command name with whitespace makes the spawn fail.
    if (h.type === "command" && Array.isArray(h.args) && typeof h.command === "string" && /\s/.test(h.command.trim()) && !/[\/\\]/.test(h.command)) {
      add("bad", "exec-command-space", lineOfValue(text, "command", h.command),
        "With \"args\" set, \"command\" is the executable only, so " + JSON.stringify(h.command) + " cannot be spawned (there is no executable by that name). Move the extra words into \"args\".");
    }
    if (typeof h["if"] === "string") {
      if (IF_EVENTS.indexOf(ev) < 0) {
        add("bad", "if-wrong-event", lineOfValue(text, "if", h["if"]),
          "\"if\" is only evaluated on " + IF_EVENTS.join(", ") + ". On " + ev + " a hook with \"if\" set does not run. Remove \"if\" and filter inside the script.");
      } else if (/&&|\|\|/.test(h["if"].replace(/\([^)]*\)/g, ""))) {
        add("warn", "if-combined", lineOfValue(text, "if", h["if"]),
          "\"if\" holds exactly one permission rule; there is no && or || syntax. Define a separate hook handler for each condition.");
      }
    }
    // hooks.md common fields: once is "Only honored for hooks declared in skill frontmatter; ignored in settings files".
    if (h.once !== undefined) {
      add("warn", "once-ignored", nthLine(text, /"once"\s*:/, 0),
        "\"once\" is only honored for hooks in skill frontmatter. In a settings file it is ignored, so this " + ev + " hook runs every time.");
    }
    if (typeof h.timeout !== "number" || h.timeout < 1000) return;
    add("warn", "timeout-ms", nthLine(text, new RegExp("\"timeout\"\\s*:\\s*" + escRe(String(h.timeout)) + "(?![0-9])"), 0),
      "\"timeout\": " + h.timeout + " is in seconds, so this " + ev + " hook may run for " + Math.round(h.timeout / 60) +
      " minutes before it is canceled. For " + h.timeout / 1000 + " seconds write " + h.timeout / 1000 + ".");
  });
}

function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function nthLine(text, re, n) {
  var lines = text.split("\n"), seen = 0;
  for (var i = 0; i < lines.length; i++) if (re.test(lines[i])) { if (seen === n) return i + 1; seen++; }
  return 0;
}
function editDistance(a, b) {
  var prev = [], cur, i, j;
  for (j = 0; j <= b.length; j++) prev[j] = j;
  for (i = 1; i <= a.length; i++) {
    cur = [i];
    for (j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function closestEvent(name) {
  var low = name.toLowerCase(), best = null, bestD = 3;
  for (var i = 0; i < HOOK_EVENTS.length; i++) {
    if (HOOK_EVENTS[i].toLowerCase() === low) return HOOK_EVENTS[i];
    var d = editDistance(low, HOOK_EVENTS[i].toLowerCase());
    if (d < bestD) { bestD = d; best = HOOK_EVENTS[i]; }
  }
  return best;
}

function check(text) {
  var obj, out = [], arrays = 0;
  try { obj = JSON.parse(text); } catch (e) { return []; }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
  function add(level, code, line, t) { var f = {level: level, code: code, text: t}; if (line) f.line = line; out.push(f); }
  if (obj.mcpServers !== undefined) {
    add("warn", "settings-mcpservers", nthLine(text, /"mcpServers"\s*:/, 0),
      "settings.json does not read an \"mcpServers\" key, so these servers never appear. Put project servers in .mcp.json at the repository root, or run claude mcp add --scope user.");
  }
  var hooks = obj.hooks;
  if (!hooks || typeof hooks !== "object" || Array.isArray(hooks)) return out;
  Object.keys(hooks).forEach(function (ev) {
    if (HOOK_EVENTS.indexOf(ev) < 0) {
      var near = closestEvent(ev);
      add("bad", "hook-event", nthLine(text, new RegExp("\"" + escRe(ev) + "\"\\s*:"), 0),
        JSON.stringify(ev) + ": not a hook event Claude Code knows, so these hooks never run." +
        (near ? " Did you mean " + JSON.stringify(near) + "?" : " Event names are case sensitive."));
      if (near) out[out.length - 1].fix = { find: "()" + escRe(JSON.stringify(ev)) + "(?=\\s*:)", to: JSON.stringify(near), what: JSON.stringify(ev) + " to " + JSON.stringify(near) };
    }
    if (!Array.isArray(hooks[ev])) return;
    hooks[ev].forEach(function (entry) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
      if (!Array.isArray(entry.hooks)) {
        var evLine = nthLine(text, new RegExp("\"" + escRe(ev) + "\"\\s*:"), 0), at = evLine;
        if (typeof entry.command === "string" || typeof entry.url === "string") {
          var needle = JSON.stringify(typeof entry.command === "string" ? entry.command : entry.url), ls = text.split("\n");
          for (var k = evLine; k < ls.length; k++) if (ls[k].indexOf(needle) >= 0) { at = k + 1; break; }
        }
        var bare = entry.type !== undefined || entry.command !== undefined || entry.url !== undefined;
        add("bad", bare ? "hook-bare-handler" : "hook-no-handlers", at,
          (bare ? "This " + ev + " entry is a hook handler placed directly under the event. " : "This " + ev + " entry has no \"hooks\" array. ") +
          "Hooks have three levels: the event, then a matcher group, then a \"hooks\" array of handlers. As written it defines no handler, so nothing runs. " +
          (bare ? "Wrap it: {\"matcher\": \"Bash\", \"hooks\": [ this object ]}; without a matcher it runs on every " + ev + "." : "Put the handlers in \"hooks\": [ ... ]."));
        return;
      }
      handlerFindings(ev, entry, text, add);
      var m = entry.matcher;
      if (typeof m === "string" && m !== "" && m !== "*" && NO_MATCHER.indexOf(ev) >= 0) {
        add("warn", "matcher-ignored", nthLine(text, new RegExp("\"matcher\"\\s*:\\s*" + escRe(JSON.stringify(m))), 0),
          ev + " has no matcher support, so \"matcher\": " + JSON.stringify(m) + " is silently ignored and the hook runs on every " + ev +
          ". Filter inside the hook script instead.");
        return;
      }
      if (Array.isArray(m)) {
        add("bad", "matcher-array", nthLine(text, /"matcher"\s*:\s*\[/, arrays++),
          "\"matcher\" must be one string, not an array: use \"Edit|Write\" to match several tools. Claude Code reports the entry as an invalid setting" +
          (STOPS_FILE.indexOf(ev) >= 0 ? ", and under " + ev + " none of this file's other hooks load either." : "."));
      } else if (typeof m === "string") {
        var badNames = m.split(/[|,]/).map(function (s) { return s.trim(); }).filter(function (s) {
          return TOOL_NAMES.some(function (t) { return t !== s && t.toLowerCase() === s; });
        });
        if (badNames.length) {
          var fix = badNames.map(function (s) { return TOOL_NAMES.filter(function (t) { return t.toLowerCase() === s; })[0]; });
          add("warn", "matcher-case", nthLine(text, new RegExp("\"matcher\"\\s*:\\s*" + escRe(JSON.stringify(m))), 0),
            "\"matcher\": " + JSON.stringify(m) + " matches nothing: matching is case sensitive and tool names are capitalized. Use " +
            fix.map(function (x) { return JSON.stringify(x); }).join(", ") + ".");
          var fixedM = m.replace(/[^|,]+/g, function (part) {
            var t = part.trim();
            var f = TOOL_NAMES.filter(function (x) { return x !== t && x.toLowerCase() === t; })[0];
            return f ? part.replace(t, f) : part;
          });
          out[out.length - 1].fix = { find: "(\"matcher\"\\s*:\\s*)" + escRe(JSON.stringify(m)), to: JSON.stringify(fixedM), what: "matcher " + JSON.stringify(m) + " to " + JSON.stringify(fixedM) };
        }
      }
    });
  });
  return out;
}

module.exports = {check: check, events: HOOK_EVENTS, closestEvent: closestEvent};
};

// ---- lib/mcp.js ----
__defs["mcp"] = function (module, exports) {
"use strict";
// GENERATED by tools/build_lint.py from the checker of https://machinebout.github.io/claude-code-mcp-json/
// Do not edit by hand: the web page and this module share one rule set.

var RESERVED = ["workspace", "claude-in-chrome", "computer-use", "Claude Preview", "Claude Browser"];
var CRED = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "AWS_BEARER_TOKEN_BEDROCK", "HTTPS_PROXY", "NPM_TOKEN"];
var KNOWN = ["command", "args", "env", "type", "url", "headers", "headersHelper", "timeout", "alwaysLoad", "discoveryCache", "oauth"];
var REMOTE = {"http": 1, "streamable-http": 1, "sse": 1, "ws": 1};

function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
function isObj(x) { return x !== null && typeof x === "object" && !Array.isArray(x); }
function isStr(x) { return typeof x === "string"; }
function strMap(x) { return isObj(x) && Object.keys(x).every(function (k) { return isStr(x[k]); }); }
function hidden(s) {
  if (s !== s.trim()) return true;
  for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c === 160 || c === 8203 || c === 8204 || c === 8205 || c === 8288 || c === 65279) return true; }
  return false;
}
function varsIn(s) {
  var out = [], re = /\$\{([^}]*)\}/g, m;
  while ((m = re.exec(s)) !== null) { var i = m[1].indexOf(":-"); out.push({name: i >= 0 ? m[1].slice(0, i) : m[1], def: i >= 0}); }
  return out;
}
function bareVars(s) { var out = [], re = /\$([A-Za-z_][A-Za-z0-9_]*)/g, m; while ((m = re.exec(s)) !== null) out.push(m[1]); return out; }

// ---------- checker ----------
function check(text) {
  var n = [];
  function add(level, code, t) { n.push({level: level, code: code, text: t}); }
  var raw = String(text || "");
  if (!raw.trim()) { add("warn", "empty", "Nothing to check yet. Paste a .mcp.json file above."); return n; }
  if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
  var doc;
  try { doc = JSON.parse(raw); } catch (e) {
    add("bad", "json", "This is not valid JSON, so no server in the file can be read. The parser says: " + e.message);
    if (/,\s*[}\]]/.test(raw)) add("warn", "json-comma", "There is a comma right before a closing bracket. JSON does not allow a trailing comma.");
    if (/^\s*\/\//m.test(raw) || /\/\*/.test(raw)) add("warn", "json-comment", "The file seems to contain a comment. JSON has no comments.");
    return n;
  }
  if (!isObj(doc)) { add("bad", "root", "The top level must be an object: { \"mcpServers\": { ... } }."); return n; }
  if (!has(doc, "mcpServers")) {
    var looks = Object.keys(doc).some(function (k) { return isObj(doc[k]) && (has(doc[k], "command") || has(doc[k], "url")); });
    if (isObj(doc.servers)) { add("bad", "no-mcpservers", "There is no \"mcpServers\" object, so Claude Code loads no server from this file. \"servers\" is the key Visual Studio reads from .mcp.json; Claude Code reads only \"mcpServers\". If this file is for Claude Code, rename the key. If Visual Studio uses it too, check that Visual Studio still loads it before you change it."); return n; }
    add("bad", "no-mcpservers", looks ? "There is no \"mcpServers\" object. Your servers sit at the top level: wrap them as { \"mcpServers\": { ... } }." : "There is no \"mcpServers\" object. Project servers are listed under that key.");
    return n;
  }
  var S = doc.mcpServers;
  if (!isObj(S)) { add("bad", "mcpservers-type", "\"mcpServers\" must be an object whose keys are the server names."); return n; }
  var extra = Object.keys(doc).filter(function (k) { return k !== "mcpServers"; });
  if (extra.length) add("warn", "top-extra", "Top-level key not described for .mcp.json: " + extra.join(", ") + ". Servers belong inside \"mcpServers\".");
  var names = Object.keys(S), local = 0, remote = 0;
  if (!names.length) add("warn", "no-servers", "\"mcpServers\" is empty: the file adds no server.");
  names.forEach(function (name) {
    var e = S[name], P = "\"" + name + "\": ";
    if (RESERVED.indexOf(name) >= 0) add("bad", "name-reserved", P + "this name is reserved by Claude Code (claude mcp add rejects it). Pick another name.");
    else if (!/^[A-Za-z0-9_-]+$/.test(name)) add("warn", "name-chars", P + "a server name should use only letters, numbers, hyphens and underscores.");
    if (!isObj(e)) { add("bad", "entry-type", P + "the entry must be an object."); return; }
    var hasType = has(e, "type"), type = e.type, kind = "skip";
    if (!hasType || type === "stdio") kind = "stdio";
    else if (isStr(type) && REMOTE[type]) kind = "remote";
    else if (type === "sdk") add("warn", "sdk", P + "type \"sdk\" can only be registered by an SDK host application. Claude Code skips it in .mcp.json.");
    else add("bad", "type-unknown", P + "type " + JSON.stringify(type) + " is not a transport the documentation lists. Use \"http\", \"ws\" or \"sse\" for a remote server, or leave type out for a local command.");
    var urlNoType = !hasType && has(e, "url");
    if (urlNoType) add("bad", "url-no-type", P + "has a \"url\" but no \"type\". Claude Code reads an entry with no type as a stdio server, so this is a configuration error. Add \"type\": \"http\".");
    if (kind === "stdio") {
      local++;
      if (!has(e, "command")) { if (!urlNoType) add("bad", "no-command", P + "has no \"command\". An entry with no type is a local (stdio) server and needs the command that starts it."); }
      else if (!isStr(e.command) || !e.command.trim()) add("bad", "command-type", P + "\"command\" must be a non-empty string.");
      if (has(e, "args") && !(Array.isArray(e.args) && e.args.every(isStr))) add("warn", "args-type", P + "\"args\" should be a list of strings, one argument each.");
      if (has(e, "env") && !strMap(e.env)) add("warn", "env-type", P + "\"env\" should be an object of string values. Put numbers in quotes.");
    }
    if (kind === "remote") {
      remote++;
      if (!has(e, "url")) add("bad", "no-url", P + "type \"" + type + "\" needs a \"url\".");
      else if (!isStr(e.url) || !e.url.trim()) add("bad", "url-type", P + "\"url\" must be a non-empty string.");
      else {
        var u = e.url.trim();
        if (u.indexOf("${") !== 0 && !(type === "ws" ? /^wss?:\/\//i : /^https?:\/\//i).test(u)) add("warn", "url-scheme", P + "the url does not start with " + (type === "ws" ? "ws:// or wss://" : "http:// or https://") + ".");
      }
      if (type === "sse") add("warn", "sse", P + "the SSE transport is deprecated. Use \"type\": \"http\" if the server offers it.");
      if (has(e, "headers") && !strMap(e.headers)) add("warn", "headers-type", P + "\"headers\" should be an object of string values.");
    }
    if (has(e, "timeout") && !(typeof e.timeout === "number" && isFinite(e.timeout) && e.timeout >= 1000)) add("bad", "timeout", P + "\"timeout\" is a number of milliseconds and the minimum is 1000. Ten minutes is 600000.");
    if (has(e, "alwaysLoad") && typeof e.alwaysLoad !== "boolean") add("warn", "alwaysload-type", P + "\"alwaysLoad\" should be true or false, without quotes.");
    if (has(e, "oauth")) {
      if (!isObj(e.oauth)) add("warn", "oauth-type", P + "\"oauth\" should be an object.");
      else {
        if (has(e.oauth, "scopes") && !isStr(e.oauth.scopes)) add("bad", "oauth-scopes", P + "\"oauth.scopes\" is a single string with the scopes separated by spaces, not a list.");
        if (has(e.oauth, "authServerMetadataUrl") && !(isStr(e.oauth.authServerMetadataUrl) && /^https:\/\//i.test(e.oauth.authServerMetadataUrl))) add("bad", "oauth-meta", P + "\"oauth.authServerMetadataUrl\" must use https://.");
        var cp = e.oauth.callbackPort;
        if (has(e.oauth, "callbackPort") && !(typeof cp === "number" && cp % 1 === 0 && cp >= 1 && cp <= 65535)) add("warn", "oauth-port", P + "\"oauth.callbackPort\" should be a port number, without quotes.");
      }
    }
    var unknown = Object.keys(e).filter(function (k) { return KNOWN.indexOf(k) < 0; });
    if (unknown.length) add("warn", "field-unknown", P + "field not known to this checker: " + unknown.join(", ") + ". Check the spelling against the documentation (for example \"args\", \"headers\").");

    var vals = [], f = function (where, v, rem) { if (isStr(v)) vals.push({where: where, v: v, rem: rem}); };
    f("command", e.command, false); f("url", e.url, true);
    if (Array.isArray(e.args)) e.args.forEach(function (a) { f("args", a, false); });
    if (isObj(e.env)) Object.keys(e.env).forEach(function (k) { f("env", e.env[k], false); });
    if (isObj(e.headers)) Object.keys(e.headers).forEach(function (k) { f("headers", e.headers[k], true); });
    var hid = [], cred = [], pdir = false, plug = [], bare = [];
    vals.forEach(function (x) {
      if (hidden(x.v) && hid.indexOf(x.where) < 0) hid.push(x.where);
      varsIn(x.v).forEach(function (v) {
        if (x.rem && kind === "remote" && CRED.indexOf(v.name) >= 0 && cred.indexOf(v.name) < 0) cred.push(v.name);
        if (v.name === "CLAUDE_PROJECT_DIR" && !v.def) pdir = true;
        if ((v.name === "CLAUDE_PLUGIN_ROOT" || v.name === "CLAUDE_PLUGIN_DATA") && plug.indexOf(v.name) < 0) plug.push(v.name);
      });
      bareVars(x.v).forEach(function (b) { if (bare.indexOf(b) < 0) bare.push(b); });
    });
    if (hid.length) add("warn", "hidden-ws", P + "a value in " + hid.join(", ") + " starts or ends with whitespace, or contains an invisible character. Claude Code warns about this; retype the value.");
    if (cred.length) add("warn", "cred-var", P + "${" + cred.join("}, ${") + "} in a remote server's url or headers is read as empty, not expanded. Use a variable name of your own for this server.");
    if (pdir) add("warn", "project-dir", P + "${CLAUDE_PROJECT_DIR} is only set in the server's own environment. In a project .mcp.json write ${CLAUDE_PROJECT_DIR:-.}");
    if (plug.length) add("warn", "plugin-var", P + "${" + plug.join("}, ${") + "} is a placeholder for a plugin's own MCP config.");
    if (bare.length) add("warn", "bare-var", P + "$" + bare.join(", $") + " is not expanded. Only ${VAR} and ${VAR:-default} are.");
    var secret = false;
    if (isObj(e.headers)) Object.keys(e.headers).forEach(function (k) { var v = e.headers[k]; if (/^(authorization|x-api-key|api-key)$/i.test(k) && isStr(v) && v.trim() && v.indexOf("${") < 0) secret = true; });
    if (isObj(e.env)) Object.keys(e.env).forEach(function (k) { var v = e.env[k]; if (/(KEY|TOKEN|SECRET|PASSWORD|PASSWD)/i.test(k) && isStr(v) && v.trim() && v.indexOf("${") < 0 && v.indexOf("$") !== 0) secret = true; });
    if (secret) add("warn", "secret-literal", P + "looks like a secret typed straight into the file. A project .mcp.json is shared through version control: reference a variable such as ${API_KEY} instead.");
  });
  if (names.length) add("ok", "summary", names.length + (names.length === 1 ? " server" : " servers") + " read: " + local + " local (stdio), " + remote + " remote. Claude Code asks for approval before it uses servers from a project .mcp.json.");
  if (!n.some(function (x) { return x.level !== "ok"; })) add("ok", "clean", "No problems found by these checks.");
  return n;
}

module.exports = { check: check };
};

// ---- lib/permissions.js ----
__defs["permissions"] = function (module, exports) {
"use strict";
// GENERATED by tools/build_lint.py from the checker of https://machinebout.github.io/claude-code-permissions/
// Do not edit by hand: the web page and this module share one rule set.

function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]; }); }
// ----- checker: one rule -> list of {lvl, msg}
function check(rule, kind, scope) {
  var o = [], m = /^([A-Za-z_*][\w*.-]*)(?:\((.*)\))?$/.exec(rule), tool, spec;
  if (!m || (rule.indexOf("(") >= 0 && rule.slice(-1) !== ")")) {
    return [{lvl: "bad", msg: "Malformed. A rule is <code>Tool</code> or <code>Tool(specifier)</code> and must end at the closing bracket."}];
  }
  tool = m[1]; spec = m[2];
  if (spec === "") o.push({lvl: "bad", msg: "Empty brackets. Write the bare tool name to match every use of the tool."});
  if (/^mcp__/.test(tool)) {
    if (spec !== undefined) o.push({lvl: "bad", msg: "Claude Code skips any <code>mcp__</code> rule that has brackets when it loads a settings file."});
    if (kind === "allow" && /\*/.test(tool) && !/^mcp__[^*_](?:[^*]*?)__/.test(tool)) o.push({lvl: "bad", msg: "Skipped as an allow rule: a wildcard is accepted only after a named server, as in <code>mcp__github__*</code>."});
    return o;
  }
  if (/\*/.test(tool)) {
    if (kind === "allow") o.push({lvl: "bad", msg: "Skipped: allow rules do not accept a wildcard in the tool name (except after <code>mcp__server__</code>)."});
    return o;
  }
  if (spec === undefined) {
    if (kind === "allow" && tool === "Bash") o.push({lvl: "warn", msg: "Allows every shell command without asking."});
    if (kind === "deny") o.push({lvl: "ok", msg: "Removes the " + esc(tool) + " tool from the agent's context entirely."});
    return o;
  }
  if (tool === "Write" || tool === "NotebookEdit" || tool === "MultiEdit") {
    if (spec !== "*") o.push({lvl: "bad", msg: "Does nothing: paths are not matched for " + tool + ". Use <code>Edit(" + esc(spec) + ")</code>."});
  } else if (tool === "Grep" || tool === "Glob") {
    if (spec !== "*") o.push({lvl: "bad", msg: "Does nothing: paths are not matched for " + tool + ". Use <code>Read(" + esc(spec) + ")</code>."});
  } else if (tool === "Bash" || tool === "PowerShell") {
    if (/^command\s*:/.test(spec)) o.push({lvl: "bad", msg: "Ignored: the command text cannot be matched as a parameter. Write <code>" + tool + "(" + esc(spec.replace(/^command\s*:\s*/, "")) + ")</code>."});
    var body = spec.replace(/:\*$/, " *");
    if (/:\*/.test(body)) return o.concat([{lvl: "bad", msg: "<code>:*</code> only works at the very end of a rule. Here the colon is read as a literal character."}]);
    var first = body.indexOf("*"), words = body.slice(0, first < 0 ? body.length : first).trim().split(/\s+/).filter(Boolean);
    if (kind === "allow" && first >= 0) {
      if (words.length === 0) o.push({lvl: "warn", msg: "The wildcard stands in for the program, so any program matches."});
      else if (words.length === 1 && /\*\s*\S/.test(body)) o.push({lvl: "warn", msg: "Wildcard before the subcommand: this matches every <code>" + esc(words[0]) + "</code> subcommand and any option before it. Put the <code>*</code> after the subcommand."});
      else if (words.length === 1 && /^(git|npm|pnpm|yarn|bun|docker|kubectl|gh|cargo|go|pip|python|python3|node|make|terraform|aws|gcloud|az)$/.test(words[0])) o.push({lvl: "warn", msg: "Allows every <code>" + esc(words[0]) + "</code> command. Name the subcommand, for example <code>Bash(" + esc(words[0]) + " " + (words[0] === "git" ? "commit" : "test") + " *)</code>."});
      if (/^(npx|bunx|pnpm dlx|docker exec|docker run|direnv exec|devbox run|mise exec|sh -c|bash -c|env)$/.test(words.join(" "))) o.push({lvl: "warn", msg: "This runner executes whatever follows it, so the rule approves any command. Include the inner command, for example <code>Bash(devbox run npm test)</code>."});
    }
    if (first >= 0 && body.length > 1 && body.slice(-1) === "*" && body.slice(-2, -1) !== " " && /^[\w.-]+\*$/.test(body)) o.push({lvl: "warn", msg: "No space before <code>*</code>, so this also matches longer program names (<code>ls*</code> matches <code>lsof</code>). Write <code>" + tool + "(" + esc(body.slice(0, -1)) + " *)</code> unless you mean that."});
    if (kind === "allow" && /^(curl|wget)\s+\S*(https?:|\/\/)/.test(body)) o.push({lvl: "warn", msg: "URL patterns in a Bash rule are fragile (options before the URL, another protocol or a redirect all get past). Prefer <code>WebFetch(domain:...)</code>."});
  } else if (tool === "Read" || tool === "Edit") {
    if (/^(file_path|path)\s*:/.test(spec)) o.push({lvl: "bad", msg: "Ignored: write the path itself, as in <code>" + tool + "(./path)</code>."});
    else if (/^\/(Users|home|root|etc|var|tmp|opt|usr|mnt|private|[a-zA-Z]\/)/.test(spec) && !/^\/\//.test(spec)) o.push({lvl: "bad", msg: "One leading slash is not an absolute path: it anchors at " + (scope === "user" ? "<code>~/.claude</code>" : "the project folder") + ". Write <code>" + tool + "(/" + esc(spec) + ")</code>."});
    else if (/^[A-Za-z]:[\\\/]/.test(spec)) o.push({lvl: "bad", msg: "Windows paths are matched in POSIX form. Write <code>" + tool + "(//" + esc(spec.charAt(0).toLowerCase() + "/" + spec.slice(3).replace(/\\/g, "/")) + ")</code>."});
    else if (/^\/[^\/]/.test(spec) && scope === "user") o.push({lvl: "warn", msg: "In user settings a single leading slash anchors at <code>~/.claude</code>, not at your projects. Use <code>**/" + esc(spec.slice(1)) + "</code>, <code>~/...</code> or <code>//...</code>."});
    else if (kind === "allow" && /^[^\/.~*][^\/]*\/\*\*$/.test(spec)) o.push({lvl: "ok", msg: "As an allow rule this matches only <code>" + esc(spec.slice(0, -3)) + "</code> in the current directory. For any depth write <code>**/" + esc(spec) + "</code>."});
    if (tool === "Read" && kind === "allow" && spec === "*") o.push({lvl: "ok", msg: "Adds nothing: reads inside the working directory are already allowed."});
  } else if (tool === "WebFetch") {
    if (/^url\s*:/.test(spec)) o.push({lvl: "bad", msg: "Ignored: use <code>WebFetch(domain:host)</code>."});
    else if (!/^domain\s*:/.test(spec)) o.push({lvl: "bad", msg: "WebFetch rules need the <code>domain:</code> prefix, as in <code>WebFetch(domain:example.com)</code>."});
    else {
      var d = spec.replace(/^domain\s*:\s*/, "");
      if (/[\/:]/.test(d)) o.push({lvl: "bad", msg: "Only the host name is matched. Remove the protocol and path: <code>WebFetch(domain:" + esc(d.replace(/^[a-z]+:\/\//, "").split("/")[0]) + ")</code>."});
      else if (/^\*\./.test(d)) o.push({lvl: "ok", msg: "Matches subdomains at any depth but not <code>" + esc(d.slice(2)) + "</code> itself. Add a second rule for the bare domain if you need it."});
    }
  }
  return o;
}

function plain(html) { return String(html).replace(/<\/?code>/g, "`").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"); }

// text: the content of a settings.json file. scope: "project" (default) or "user".
function checkSettings(text, scope) {
  var n = [];
  function add(level, code, t) { n.push({level: level, code: code, text: t}); }
  var raw = String(text || "");
  if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
  var doc;
  try { doc = JSON.parse(raw); } catch (e) { add("bad", "json", "This is not valid JSON, so the file cannot be read. The parser says: " + e.message); return n; }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) { add("bad", "root", "The top level must be an object."); return n; }
  var P = doc.permissions;
  if (P === undefined) { add("ok", "no-permissions", "No permissions block in this file."); return n; }
  if (P === null || typeof P !== "object" || Array.isArray(P)) { add("bad", "permissions-type", "\"permissions\" must be an object with allow, ask and deny lists."); return n; }
  var count = 0;
  ["allow", "ask", "deny"].forEach(function (kind) {
    var L = P[kind];
    if (L === undefined) return;
    if (!Array.isArray(L)) { add("bad", "list-type", "permissions." + kind + " must be a list of rule strings."); return; }
    L.forEach(function (rule) {
      if (typeof rule !== "string") { add("bad", "rule-type", "permissions." + kind + ": a rule must be a string, found " + JSON.stringify(rule) + "."); return; }
      count++;
      check(rule.trim(), kind, scope || "project").forEach(function (x) { add(x.lvl, "perm-" + kind, kind + " rule " + rule.trim() + ": " + plain(x.msg)); });
    });
  });
  add("ok", "summary", count + (count === 1 ? " permission rule read." : " permission rules read."));
  if (!n.some(function (x) { return x.level !== "ok"; })) add("ok", "clean", "No problems found by these checks.");
  return n;
}

// Permission findings plus the hook checks of lib/hooks.js (misspelled events, matcher mistakes, handlers outside
// a matcher group, mcpServers in settings).
function checkAll(text, scope) {
  var n = checkSettings(text, scope);
  var raw = String(text || "");
  if (raw.charCodeAt(0) === 65279) raw = raw.slice(1);
  var h = __req("hooks").check(raw);
  if (h.length) n = n.filter(function (x) { return x.code !== "clean"; }).concat(h);
  return n;
}

module.exports = { check: checkAll, permissionsOnly: checkSettings, rule: check };
};

// ---- lib/skill.js ----
__defs["skill"] = function (module, exports) {
"use strict";
// Checks a Claude Code skill file (.claude/skills/<name>/SKILL.md). No dependencies.
// Same rules as the SKILL.md generator at https://machinebout.github.io/skill-md-generator/
var agent = __req("agent");

var CAP = 1536, MAXLINES = 500;
var FIELDS = ["name", "description", "when_to_use", "argument-hint", "arguments", "disable-model-invocation",
  "user-invocable", "allowed-tools", "disallowed-tools", "model", "effort", "context", "agent", "paths", "shell",
  "license", "compatibility", "metadata"];

function norm(k) { return k.toLowerCase().replace(/[_-]/g, ""); }
function oneLine(s) { return String(s || "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim(); }
function hidden(c) { return c < 32 || (c >= 127 && c <= 160) || (c >= 8203 && c <= 8207) || (c >= 8234 && c <= 8238) || (c >= 8288 && c <= 8297) || c === 65279 || (c >= 57344 && c <= 63743); }
function any(s, f) { for (var i = 0; i < s.length; i++) { if (f(s.charCodeAt(i))) return true; } return false; }
function text(f) { return f && (f.kind === "plain" || f.kind === "block") ? f.value : ""; }
function readable(f) { return !f || f.kind === "plain" || f.kind === "block"; }

function check(src) {
  var n = [];
  function add(level, code, t, line) { n.push({level: level, code: code, text: t, line: line || 1}); }
  var fm = agent.frontmatter(src);
  if (fm.error === "unclosed") { add("bad", "frontmatter-unclosed", "The frontmatter block is opened with --- but never closed."); return n; }
  if (fm.error === "none") fm = {fields: {}, order: [], unread: [], bodyLine: 1, body: String(src || "")};
  var F = fm.fields, body = fm.body;
  fm.order.forEach(function (k) {
    if (FIELDS.indexOf(k) >= 0) return;
    var hit = FIELDS.filter(function (x) { return norm(x) === norm(k); })[0];
    if (hit) add("warn", "field-case", "\"" + k + "\" is probably meant to be \"" + hit + "\", the spelling the documentation uses.", F[k].line);
  });
  if (F.name && F.name.kind === "plain" && F.name.value) {
    var raw = F.name.value;
    if (/[<>]/.test(raw)) add("bad", "name-angle", "The name contains < or >. Claude Code refuses such a name: the / menu does not show it and typing it does not start the skill.", F.name.line);
    if (any(raw, hidden)) add("bad", "name-hidden", "The name contains a hidden or special character (control character, no-break space, zero-width or direction mark). Claude Code refuses such a name.", F.name.line);
    if (raw !== raw.trim() || / {2,}/.test(raw)) add("bad", "name-spaces", "The name starts or ends with a space, or has two spaces in a row. Claude Code refuses such a name.", F.name.line);
  }
  var d = oneLine(text(F.description)), w = oneLine(text(F.when_to_use)), total = d.length + w.length;
  if (!d && readable(F.description)) add("warn", "desc-empty", "No description. Claude Code will use the first non-empty line of the instructions instead, and Claude decides from the description when to use the skill.", F.description ? F.description.line : 1);
  if (total > CAP) add("warn", "desc-long", "Description plus when_to_use are " + total + " characters. Together they are cut off at " + CAP + " characters in the skill listing, so the end will be missing.", F.description ? F.description.line : 1);
  if (/[<>]/.test(d + w)) add("warn", "desc-angle", "The description contains < or >. In the skill listing they show as &lt; and &gt;.", F.description ? F.description.line : 1);
  if (text(F["disable-model-invocation"]) === "true" && w) add("warn", "when-unused", "when_to_use has no effect here: with disable-model-invocation the description is not loaded into Claude's context.", F.when_to_use.line);
  if (text(F.agent) && text(F.context) !== "fork") add("warn", "agent-nofork", "An agent is set but the skill does not run in a fork. The agent field only applies with context: fork.", F.agent.line);
  var A = F.arguments, named = [];
  if (A && A.kind === "list") named = A.items;
  else if (A && A.kind === "plain") named = A.value.split(/[\s,]+/).filter(function (x) { return x; });
  named.forEach(function (a) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(a)) add("warn", "arg-name", "Named argument \"" + a + "\" should be one plain word (letters, numbers, underscore) so that $" + a.replace(/[^A-Za-z0-9_]/g, "") + " can be found in the text.", A.line);
    else if (body.indexOf("$" + a) < 0) add("warn", "arg-unused", "Named argument \"" + a + "\" is declared but $" + a + " does not appear in the instructions.", A.line);
  });
  var usesArgs = /\$ARGUMENTS|\$\d/.test(body) || named.some(function (a) { return body.indexOf("$" + a) >= 0; });
  if (text(F["argument-hint"]) && !usesArgs) add("warn", "hint-unused", "There is an argument hint but no $ARGUMENTS, $0 or $name in the instructions. Claude Code will add the arguments at the end as \"ARGUMENTS: <value>\"; place them where you want them instead.", F["argument-hint"].line);
  if (/(^|[^\\$\w])\$\d+[.,]\d/.test(body)) add("warn", "dollar", "A dollar amount such as $5.00 is read as argument number 5. Write \\$5.00 for a real dollar sign.", fm.bodyLine);
  if (/\S!`[^`\n]+`/.test(body)) add("warn", "bang-inline", "A !`command` follows another character directly. The inline form only runs when the ! is at the start of a line or right after a space.", fm.bodyLine);
  if (/(^|\s)!`[^`\n]+`/.test(body) || /^```!/m.test(body)) add("ok", "bang-info", "This skill runs shell commands before Claude sees it. If one of them fails, the whole skill call stops.");
  var count = String(src || "").replace(/\r?\n$/, "").split(/\r?\n/).length;
  if (count > MAXLINES) add("warn", "too-long", "The file is " + count + " lines. Keep SKILL.md under " + MAXLINES + " lines and move reference material into separate files in the same folder.");
  if (!body.trim()) add("warn", "body-empty", "There are no instructions yet. The frontmatter alone tells Claude when to use the skill, not what to do.", fm.bodyLine);
  if (fm.unread.length) add("ok", "not-read", "Not read by this tool (left unchecked): " + fm.unread.join(", ") + ".");
  if (!n.some(function (x) { return x.level !== "ok"; })) add("ok", "clean", "No problems found by these checks.");
  return n;
}

module.exports = { check: check };
};

// ---- src/plugin.js ----
// Agent Config Check: checks the Claude Code configuration files kept in a vault.
// .mcp.json, .claude/settings.json and settings.local.json (permission rules and hooks),
// .claude/agents/**/*.md (subagents), .claude/skills/**/SKILL.md (skills), and the agents/ and skills/
// folders of a plugin (when .claude-plugin/plugin.json exists). Every folder of the vault can be a project.
// The checks live in lib/ and are bundled into main.js by build.js. No network requests.
const obsidian = require("obsidian");
const mcp = __req("mcp");
const agent = __req("agent");
const skill = __req("skill");
const perms = __req("permissions");

const DEFAULTS = { showOk: false, licenseKey: "", pro: false };
const LABEL = { bad: "ERROR", warn: "CHECK", info: "INFO", ok: "OK" };

function joinPath(a, b) {
  return obsidian.normalizePath(a ? a + "/" + b : b);
}

function checkText(kind, text) {
  if (kind === "mcp") return mcp.check(text);
  if (kind === "settings") return perms.check(text, "project");
  if (kind === "skill") return skill.check(text);
  return agent.check(text, { plugin: kind === "plugin-agent" });
}

// ---- Agent File Check Pro key (optional, paid once) also unlocks: Fix hook event names and matcher case ----
const ACC_PRO_PRODUCT_ID = "dWjDMCG9GG-iupbyE462xw==";
const ACC_PRO_URL = "https://machinebout.gumroad.com/l/agent-file-check-pro";

// Applies the safe fixes of one settings file. Returns null when nothing changed or the result is not valid JSON.
function applyFixes(text, fixes) {
  let t = text;
  const done = [];
  for (const f of fixes) {
    const re = new RegExp(f.find);
    if (!re.test(t)) continue;
    t = t.replace(re, (all, pre) => (pre || "") + f.to);
    done.push(f.what);
  }
  if (!done.length) return null;
  try { JSON.parse(t); } catch (e) { return null; }
  return { text: t, done: done };
}

async function verifyAccLicense(key) {
  const k = String(key || "").trim();
  if (!k) return { ok: false, msg: "Paste the license key from your receipt first." };
  try {
    const r = await obsidian.requestUrl({
      url: "https://api.gumroad.com/v2/licenses/verify",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: "product_id=" + encodeURIComponent(ACC_PRO_PRODUCT_ID) + "&license_key=" + encodeURIComponent(k) + "&increment_uses_count=false",
      throw: false
    });
    let j = null;
    try { j = r.json; } catch (e) { j = null; }
    const p = j && j.purchase;
    if (j && j.success && p && !p.refunded && !p.chargebacked && !p.disputed) return { ok: true, msg: "Pro is on. Thank you!" };
    return { ok: false, msg: "This key was not accepted. Check it against your receipt email." };
  } catch (e) {
    return { ok: false, msg: "Could not reach the license check. Are you online?" };
  }
}

class ProModal extends obsidian.Modal {
  constructor(app, plugin) { super(app); this.plugin = plugin; }
  onOpen() {
    const c = this.contentEl;
    c.empty();
    c.createEl("h3", { text: "Agent File Check Pro" });
    c.createEl("p", { text: "One key, paid once, unlocks Fix hook names here (misspelled hook events and lowercase tool names in matchers are corrected in settings.json, with a preview first), plus Sync agent files and Copy report as Markdown in the Agent File Check plugin and a Vault Kit of ready agent files. All checks stay free." });
    const a = c.createEl("a", { text: "Get a license key (paid once, US$9)", href: ACC_PRO_URL });
    a.setAttr("target", "_blank");
    c.createEl("p", { text: "Already have a key? Paste it here. It is checked once with Gumroad's license service; nothing else is sent." });
    const inp = c.createEl("input", { type: "text", placeholder: "License key" });
    inp.addClass("acc-key");
    const msg = c.createDiv();
    const b = c.createEl("button", { text: "Verify", cls: "mod-cta" });
    b.addEventListener("click", async () => {
      msg.setText("Checking...");
      const r = await this.plugin.setLicense(inp.value);
      msg.setText(r.msg);
      if (r.ok) window.setTimeout(() => this.close(), 900);
    });
  }
  onClose() { this.contentEl.empty(); }
}

class FixModal extends obsidian.Modal {
  constructor(app, plugin, plan) { super(app); this.plugin = plugin; this.plan = plan; }
  onOpen() {
    const c = this.contentEl;
    c.empty();
    c.addClass("acc-modal");
    c.createEl("h2", { text: "Fix hook names" });
    if (!this.plan.length) {
      c.createEl("p", { text: "Nothing to fix automatically: no misspelled hook events or lowercase matcher tool names with a clear correction." });
      return;
    }
    for (const x of this.plan) {
      const box = c.createDiv({ cls: "acc-file" });
      box.createDiv({ cls: "acc-path", text: x.path });
      for (const w of x.done) box.createDiv({ cls: "acc-row acc-warn", text: "Change " + w });
    }
    const n = this.plan.reduce((k, x) => k + x.done.length, 0);
    const b = c.createEl("button", { text: "Apply " + n + (n === 1 ? " fix" : " fixes"), cls: "mod-cta" });
    b.addEventListener("click", async () => {
      for (const x of this.plan) await this.plugin.app.vault.adapter.write(x.path, x.text);
      new obsidian.Notice("Fixed " + n + (n === 1 ? " item" : " items") + ". Restart Claude Code to load the changed settings.");
      this.close();
    });
  }
  onClose() { this.contentEl.empty(); }
}

class AgentConfigCheck extends obsidian.Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.addRibbonIcon("shield-check", "Check agent config files", () => this.checkAll());
    this.addCommand({ id: "check-all", name: "Check agent config files in this vault", callback: () => this.checkAll() });
    this.addCommand({ id: "fix-hooks", name: "Fix hook event names and matcher case (Pro)", callback: () => this.fixHooks() });
    this.addSettingTab(new SettingTab(this.app, this));
  }

  async setLicense(key) {
    const r = await verifyAccLicense(key);
    this.settings.licenseKey = String(key || "").trim();
    this.settings.pro = r.ok;
    await this.saveData(this.settings);
    return r;
  }

  async fixHooks() {
    if (!this.settings.pro) { new ProModal(this.app, this).open(); return; }
    const files = (await this.listTargets()).filter((f) => f.kind === "settings");
    const plan = [];
    for (const r of await this.checkFiles(files)) {
      const fixes = r.items.filter((x) => x.fix).map((x) => x.fix);
      if (!fixes.length) continue;
      const res = applyFixes(await this.app.vault.adapter.read(r.path), fixes);
      if (res) plan.push({ path: r.path, text: res.text, done: res.done });
    }
    new FixModal(this.app, this, plan).open();
  }

  // Lists every .md file under a folder (the adapter also sees hidden folders, which the vault index skips).
  async walkMd(dir, out) {
    let listing;
    try {
      listing = await this.app.vault.adapter.list(dir);
    } catch (e) {
      return out;
    }
    for (const f of listing.files) if (/\.md$/i.test(f)) out.push(f);
    for (const d of listing.folders) await this.walkMd(d, out);
    return out;
  }

  async listTargets() {
    const adapter = this.app.vault.adapter;
    const roots = [""].concat(this.app.vault.getAllLoadedFiles().filter((f) => f instanceof obsidian.TFolder && !f.isRoot()).map((f) => f.path));
    const files = [];
    for (const root of roots) {
      const m = joinPath(root, ".mcp.json");
      if (await adapter.exists(m)) files.push({ path: m, kind: "mcp" });
      const c = joinPath(root, ".claude");
      if (await adapter.exists(c)) {
        for (const s of ["settings.json", "settings.local.json"]) {
          const p = joinPath(c, s);
          if (await adapter.exists(p)) files.push({ path: p, kind: "settings" });
        }
        for (const p of await this.walkMd(joinPath(c, "agents"), [])) files.push({ path: p, kind: "agent" });
        for (const p of await this.walkMd(joinPath(c, "skills"), [])) if (/(^|\/)SKILL\.md$/.test(p)) files.push({ path: p, kind: "skill" });
      }
      if (await adapter.exists(joinPath(root, ".claude-plugin/plugin.json"))) {
        for (const p of await this.walkMd(joinPath(root, "agents"), [])) files.push({ path: p, kind: "plugin-agent" });
        for (const p of await this.walkMd(joinPath(root, "skills"), [])) if (/(^|\/)SKILL\.md$/.test(p)) files.push({ path: p, kind: "skill" });
      }
    }
    return files;
  }

  async checkFiles(files) {
    const results = [];
    for (const f of files) {
      let text;
      try {
        text = await this.app.vault.adapter.read(f.path);
      } catch (e) {
        continue;
      }
      let items;
      try {
        items = checkText(f.kind, text);
      } catch (e) {
        items = [{ level: "bad", code: "internal", text: "This file could not be checked: " + e.message }];
      }
      results.push({ path: f.path, kind: f.kind, items: items });
    }
    return results;
  }

  async checkAll() {
    const files = await this.listTargets();
    if (!files.length) {
      new obsidian.Notice("No .mcp.json, .claude/settings.json, subagent or skill files found in this vault.");
      return;
    }
    new ResultModal(this.app, this, await this.checkFiles(files)).open();
  }
}

function report(results) {
  const out = [];
  for (const r of results) {
    out.push(r.path);
    for (const x of r.items) out.push("  " + LABEL[x.level] + "  " + (x.line && x.level !== "ok" ? "line " + x.line + ": " : "") + x.text);
  }
  return out.join("\n");
}

class ResultModal extends obsidian.Modal {
  constructor(app, plugin, results) {
    super(app);
    this.plugin = plugin;
    this.results = results || [];
  }

  onOpen() {
    const el = this.contentEl;
    el.empty();
    el.addClass("acc-modal");
    let errors = 0;
    let checks = 0;
    for (const r of this.results) for (const x of r.items) {
      if (x.level === "bad") errors++;
      if (x.level === "warn") checks++;
    }
    el.createEl("h2", { text: "Agent config check" });
    el.createEl("p", { text: this.results.length + (this.results.length === 1 ? " file checked: " : " files checked: ") + errors + (errors === 1 ? " error, " : " errors, ") + checks + (checks === 1 ? " check." : " checks.") });
    const bar = el.createDiv({ cls: "acc-bar" });
    const copy = bar.createEl("button", { text: "Copy report" });
    copy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(report(this.results));
      new obsidian.Notice("Report copied.");
    });
    const nfix = this.results.reduce((k, r) => k + r.items.filter((x) => x.fix).length, 0);
    if (nfix) {
      const fb = bar.createEl("button", { text: "Fix " + nfix + (nfix === 1 ? " hook name" : " hook names") + (this.plugin.settings.pro ? "" : " (Pro)") });
      fb.addEventListener("click", () => { this.close(); this.plugin.fixHooks(); });
    }
    for (const r of this.results) {
      const shown = r.items.filter((x) => this.plugin.settings.showOk || x.level !== "ok");
      const bad = r.items.some((x) => x.level === "bad" || x.level === "warn");
      const box = el.createDiv({ cls: "acc-file" });
      const head = box.createDiv({ cls: "acc-path", text: r.path + (bad ? "" : "  (ok)") });
      head.toggleClass("acc-ok", !bad);
      for (const x of shown) {
        const row = box.createDiv({ cls: "acc-row acc-" + x.level });
        row.createSpan({ cls: "acc-tag", text: LABEL[x.level] || x.level });
        if (x.line && x.level !== "ok") row.createSpan({ cls: "acc-line", text: "line " + x.line });
        row.createSpan({ cls: "acc-text", text: x.text });
      }
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

class SettingTab extends obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const el = this.containerEl;
    el.empty();
    new obsidian.Setting(el)
      .setName("Show passed checks")
      .setDesc("Also list OK lines, such as the number of permission rules read.")
      .addToggle((t) => t.setValue(this.plugin.settings.showOk).onChange(async (v) => {
        this.plugin.settings.showOk = v;
        await this.plugin.saveData(this.plugin.settings);
      }));
    el.createEl("h3", { text: "Pro (optional, paid once)" });
    el.createEl("p", { text: "All checks are free. The Agent File Check Pro key adds Fix hook names here, plus Pro features in the Agent File Check plugin. The key is checked once with Gumroad's license service when you press Verify; nothing else is sent." });
    const st = new obsidian.Setting(el).setName("License key").setDesc(this.plugin.settings.pro ? "Pro is on." : "Not verified yet.");
    let val = this.plugin.settings.licenseKey || "";
    st.addText((t) => t.setPlaceholder("License key").setValue(val).onChange((v) => { val = v; }));
    st.addButton((b) => b.setButtonText("Verify").setCta().onClick(async () => {
      const r = await this.plugin.setLicense(val);
      new obsidian.Notice(r.msg);
      this.display();
    }));
    if (!this.plugin.settings.pro) el.createEl("p").createEl("a", { text: "Get a license key (US$9)", href: ACC_PRO_URL });
  }
}

module.exports = AgentConfigCheck;
module.exports._test = { checkText: checkText, report: report, applyFixes: applyFixes };
