export default function create(plugBindings) {
const LITERALS = new Set(["true", "false", "null", "undefined", "NaN", "Infinity", "None", "True", "False", "nil", "self", "this", "super"]);

const JS = new Set(("const let var function return if else for while do switch case break continue class extends new import export from default async await try catch finally throw typeof instanceof in of delete void yield static get set").split(" "));
const PY = new Set(("def class return if elif else for while break continue import from as try except finally raise with lambda pass global nonlocal yield assert del not and or in is async await match case").split(" "));
const SH = new Set(("if then else elif fi for while do done case esac function in export local return set unset source readonly shift trap").split(" "));
const C = new Set(("if else for while do switch case break continue return function class struct enum interface extends implements public private protected static final const let var new delete this super import export package namespace using template typename virtual override async await go defer chan select map range func type fn mut impl trait pub use mod match where unsafe dyn ref move loop auto extern constexpr inline sizeof typedef union volatile").split(" "));
const RB = new Set(("def end class module if elsif else unless while until for in do return yield begin rescue ensure raise require include attr_accessor true false nil self super then").split(" "));
const SQL = new Set(("select from where insert into update delete create table alter drop join left right inner outer on group by order having limit offset as and or not null is in values set distinct union all case when then else end".split(" ")));

const LANG = {
  js: { line: ["//"], block: [["/*", "*/"]], keywords: JS, literals: LITERALS, backtick: true },
  json: { line: ["//"], block: [["/*", "*/"]], keywords: new Set(), literals: LITERALS, jsonLike: true, backtick: false },
  py: { line: ["#"], block: [], keywords: PY, literals: LITERALS, backtick: false },
  sh: { line: ["#"], block: [], keywords: SH, literals: LITERALS, backtick: true },
  yaml: { line: ["#"], block: [], keywords: new Set(), literals: LITERALS, jsonLike: true, backtick: false },
  toml: { line: ["#"], block: [], keywords: new Set(), literals: LITERALS, jsonLike: true, backtick: false },
  css: { line: [], block: [["/*", "*/"]], keywords: new Set(), literals: LITERALS, jsonLike: true, backtick: false },
  c: { line: ["//"], block: [["/*", "*/"]], keywords: C, literals: LITERALS, backtick: false },
  rb: { line: ["#"], block: [], keywords: RB, literals: LITERALS, backtick: false },
  sql: { line: ["--"], block: [["/*", "*/"]], keywords: SQL, literals: new Set(["null", "true", "false"]), backtick: false, insensitive: true },
};

const EXT = {
  js: "js", mjs: "js", cjs: "js", jsx: "js", ts: "js", tsx: "js", mts: "js", cts: "js",
  json: "json", jsonc: "json",
  py: "py", pyw: "py",
  sh: "sh", bash: "sh", zsh: "sh", fish: "sh", ksh: "sh",
  yaml: "yaml", yml: "yaml", toml: "toml",
  css: "css", scss: "css", less: "css",
  c: "c", h: "c", cc: "c", cpp: "c", cxx: "c", hpp: "c", cs: "c", java: "c", go: "c", rs: "c", kt: "c", swift: "c",
  rb: "rb", sql: "sql",
};

const WORD = /[\p{L}\p{N}_$]/u;
const NUMBER = /\d[\w.]*/y;

// The first non-space character at or after index, without slicing the tail.
function nextSignificant(text, index) {
  while (index < text.length && /\s/.test(text[index])) index++;
  return text[index];
}

function languageFor(path) {
  const ext = path.split(".").pop().toLowerCase();
  return EXT[ext] ?? null;
}

function push(out, kind, text) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kind === kind) last.text += text;
  else out.push({ kind, text });
}

function highlight(text, language) {
  const cfg = LANG[language];
  if (!cfg || !text) return null;
  const insensitive = cfg.insensitive ? text.toLowerCase() : null;
  const out = [];
  let i = 0;
  while (i < text.length) {
    const block = cfg.block.find(([open]) => text.startsWith(open, i));
    if (block) {
      const end = text.indexOf(block[1], i + block[0].length);
      const stop = end < 0 ? text.length : end + block[1].length;
      push(out, "comment", text.slice(i, stop));
      i = stop;
      continue;
    }
    const line = cfg.line.find(mark => text.startsWith(mark, i));
    if (line) { push(out, "comment", text.slice(i)); break; }
    const ch = text[i];
    if (ch === '"' || ch === "'" || (cfg.backtick && ch === "`")) {
      let j = i + 1;
      while (j < text.length) {
        if (text[j] === "\\") { j += 2; continue; }
        if (text[j] === ch) { j++; break; }
        j++;
      }
      const kind = cfg.jsonLike && nextSignificant(text, j) === ":" ? "property" : "string";
      push(out, kind, text.slice(i, Math.min(j, text.length)));
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) && !WORD.test(text[i - 1] ?? "")) {
      NUMBER.lastIndex = i;
      const match = NUMBER.exec(text);
      if (match) {
        push(out, "number", match[0]);
        i += match[0].length;
        continue;
      }
    }
    if (WORD.test(ch)) {
      let j = i + 1;
      while (j < text.length && WORD.test(text[j])) j++;
      const word = text.slice(i, j);
      const probe = insensitive ? insensitive.slice(i, j) : word;
      let kind = cfg.keywords.has(probe) ? "keyword" : (cfg.literals.has(probe) ? "constant" : null);
      if (!kind) {
        const next = nextSignificant(text, j);
        if (cfg.jsonLike && next === ":") kind = "property";
        else if (next === "(") kind = "func";
        else if (/^[A-Z]/.test(word) && word.length > 1) kind = "type";
      }
      push(out, kind, word);
      i = j;
      continue;
    }
    push(out, null, ch);
    i++;
  }
  return out;
}

return { languageFor: languageFor, highlight: highlight };
}
