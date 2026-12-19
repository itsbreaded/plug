import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import dark from 'shiki/themes/github-dark.mjs';
import light from 'shiki/themes/github-light.mjs';
import javascript from 'shiki/langs/javascript.mjs';
import typescript from 'shiki/langs/typescript.mjs';
import tsx from 'shiki/langs/tsx.mjs';
import json from 'shiki/langs/json.mjs';
import python from 'shiki/langs/python.mjs';
import bash from 'shiki/langs/bash.mjs';
import powershell from 'shiki/langs/powershell.mjs';
import rust from 'shiki/langs/rust.mjs';
import html from 'shiki/langs/html.mjs';
import css from 'shiki/langs/css.mjs';
import sql from 'shiki/langs/sql.mjs';
import yaml from 'shiki/langs/yaml.mjs';
import go from 'shiki/langs/go.mjs';
import csharp from 'shiki/langs/csharp.mjs';

const ready = createHighlighterCore({
  themes: [dark, light],
  langs: [javascript, typescript, tsx, json, python, bash, powershell, rust, html, css, sql, yaml, go, csharp],
  engine: createJavaScriptRegexEngine(),
});
export async function highlight(code, lang) {
  const highlighter = await ready;
  return highlighter.codeToHtml(code, {
    lang, themes: { light: 'github-light', dark: 'github-dark' },
    defaultColor: false,
  });
}
