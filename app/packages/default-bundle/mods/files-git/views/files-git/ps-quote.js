export default function create(plugBindings) {
// A PowerShell double-quoted literal for arbitrary text. Curly quotes are
// quote delimiters to PowerShell too, so they go through [char]; backtick,
// dollar and double quote are escaped.
function psLiteral(value) {
  let out = '"';
  for (const ch of String(value ?? "")) {
    const code = ch.codePointAt(0);
    if (ch === "`" || ch === "\"" || ch === "$") out += `\`${ch}`;
    else if (code < 32 || (code >= 0x2018 && code <= 0x201f) || code === 0x7f) out += `$([char]0x${code.toString(16)})`;
    else out += ch;
  }
  return `${out}"`;
}

return { psLiteral: psLiteral };
}
