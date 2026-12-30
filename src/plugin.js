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

const DEFAULTS = { showOk: false };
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

class AgentConfigCheck extends obsidian.Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.addRibbonIcon("shield-check", "Check agent config files", () => this.checkAll());
    this.addCommand({ id: "check-all", name: "Check agent config files in this vault", callback: () => this.checkAll() });
    this.addSettingTab(new SettingTab(this.app, this));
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
  }
}

module.exports = AgentConfigCheck;
module.exports._test = { checkText: checkText, report: report };
