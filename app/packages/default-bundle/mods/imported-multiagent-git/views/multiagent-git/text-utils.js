export default function create(plugBindings) {
// UTF-8 byte length without Node's Buffer/TextEncoder (QuickJS host).
function utf8Length(text) {
  let bytes = 0;
  for (const ch of String(text ?? "")) {
    const code = ch.codePointAt(0);
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

return { utf8Length: utf8Length };
}
