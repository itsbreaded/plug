import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stage } from './stage.mjs';
import { sourceEditor } from './source-editor.js';

test('staging refuses collisions, nested output, unrelated mods and changed editor hooks', async t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'plug-stage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const original = join(root, 'original');
  const output = join(root, 'candidate');
  fs.mkdirSync(original);
  fs.mkdirSync(join(root, 'existing'));
  await assert.rejects(stage(original, join(root, 'existing')), /already exists/);
  await assert.rejects(stage(original, join(original, 'nested')), /outside/);
  const manifest = join(original, 'mod.json');
  fs.writeFileSync(manifest, '{}');
  await assert.rejects(stage(original, output), /standalone/);
  fs.writeFileSync(manifest, JSON.stringify({ id: 'imported-multiagent-git' }));
  const marker = 'Editor: { new: (s) => input(s, true) },';
  for (const source of ['customized', marker + marker]) {
    fs.writeFileSync(join(original, 'gpui.js'), source);
    await assert.rejects(stage(original, output), /Unexpected Files/);
    assert.equal(fs.readFileSync(join(original, 'gpui.js'), 'utf8'), source);
    assert.equal(fs.existsSync(output), false);
  }
});

test('mixed line endings keep the original read-only textarea', () => {
  const factory = sourceEditor({ forwardRef: fn => fn }, () => ({ tag: 'textarea', props: {} }));
  assert.equal(factory.new({ text: 'A\r\nB\n' }).tag, 'textarea');
  const state = { text: 'A\nB\n' };
  assert.equal(factory.new(state).props.documentState, state);
});
