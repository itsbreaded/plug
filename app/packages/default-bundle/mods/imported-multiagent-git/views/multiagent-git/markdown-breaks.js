export default function create(plugBindings) {
// Obsidian treats a single newline inside a paragraph or list item as a line
// break ("Strict line breaks" off). CommonMark joins those lines with a space,
// which closed up Jira-style notes (`**Notes for QA**` right after a bullet).
// Mark the break with two trailing spaces so TextView draws it; fenced and
// indented code, for which trailing spaces are content, is untouched.
const fence = /^ {0,3}(`{3,}|~{3,})/;

function hardLineBreaks(text) {
  if (!text.includes("\n")) return text;
  const lines = text.split("\n");
  const out = [];
  let open = null, indentedCode = false, inList = false, previousBlank = true;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const wasOpen = open !== null;
    if (wasOpen) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === open[0] && close[1].length >= open.length) open = null;
    } else {
      const marker = fence.exec(line);
      if (marker && (marker[1][0] === "~" || !line.slice(marker[0].length).includes("`"))) open = marker[1];
    }
    const body = line.endsWith("\r") ? line.slice(0, -1) : line;
    const next = lines[index + 1];
    const indented = /^(?: {4}|\t)/.test(body);
    const blank = body.trim() === "";
    const wasInList = inList;
    // A list item and its indented continuation are content, not code; a
    // 4-space line after a blank that is not part of a list is code.
    if (!blank && /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]/.test(body)) inList = true;
    else if (!blank && !indented) inList = false;
    if (blank) indentedCode = false;
    else if (indented && !inList && (indentedCode || previousBlank)) indentedCode = true;
    else if (!indented) indentedCode = false;
    const code = wasOpen || open !== null || indentedCode;
    const already = / {2,}$/.test(body) || body.endsWith("\\");
    const breakHere = !code && !blank && !already && next !== undefined && next.trim() !== "";
    // A lazy continuation (Jira's **Notes for QA** after a bullet) must align
    // with the bullet text. Source indentation makes the native renderer hang
    // it at ~60 px, far right of the text (~36 px); an en space at the margin
    // shifts it to the text without starting a list continuation.
    const item = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]/.test(body);
    const continuation = wasInList && !blank && !indented && !item && !code && !previousBlank;
    const content = continuation ? `\u2002${body}` : body;
    out.push(breakHere ? `${content}  ${line.endsWith("\r") ? "\r" : ""}` : (continuation ? content : line));
    previousBlank = blank;
  }
  return out.join("\n");
}

return { hardLineBreaks: hardLineBreaks };
}
