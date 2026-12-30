// Builds main.js from lib/*.js and src/plugin.js. No dependencies: run with `node build.js` (or `npm run build`).
// Each lib file is wrapped in a function, and require("./x.js") between lib files becomes __req("x").
"use strict";
const fs = require("fs");
const path = require("path");

const LIBS = ["agent", "hooks", "mcp", "permissions", "skill"];
const parts = [
  '"use strict";',
  "// Agent Config Check. Built by build.js from lib/ and src/plugin.js. Source: https://github.com/machinebout/agent-config-check",
  "const __defs = {};",
  "const __cache = {};",
  "function __req(name) {",
  "  if (!__cache[name]) {",
  "    const module = { exports: {} };",
  "    __defs[name](module, module.exports);",
  "    __cache[name] = module.exports;",
  "  }",
  "  return __cache[name];",
  "}"
];
for (const name of LIBS) {
  let src = fs.readFileSync(path.join(__dirname, "lib", name + ".js"), "utf8");
  src = src.replace(/require\("\.\/([a-z]+)\.js"\)/g, '__req("$1")');
  parts.push("", "// ---- lib/" + name + ".js ----", "__defs[" + JSON.stringify(name) + "] = function (module, exports) {", src.trimEnd(), "};");
}
parts.push("", "// ---- src/plugin.js ----", fs.readFileSync(path.join(__dirname, "src", "plugin.js"), "utf8").trimEnd(), "");
fs.writeFileSync(path.join(__dirname, "main.js"), parts.join("\n"));
console.log("main.js written");
