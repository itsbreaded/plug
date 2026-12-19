import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planLaunch as kilo } from '../packages/default-bundle/mods/harness-support/windows-kilo-launch.mjs';
import { planLaunch as qwen } from '../packages/default-bundle/mods/harness-support/windows-qwen-launch.mjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startupCoverage } from '../packages/default-bundle/mods/harness-support/main.js';
import { introduction } from '../packages/default-bundle/mods/harness-support/introduction.mjs';
import { planLaunch as claude } from '../packages/default-bundle/mods/harness-support/windows-claude-launch.mjs';
import { planLaunch as copilot } from '../packages/default-bundle/mods/harness-support/windows-copilot-launch.mjs';
import { planLaunch as opencode } from '../packages/default-bundle/mods/harness-support/windows-opencode-launch.mjs';
import { planLaunch as pi } from '../packages/default-bundle/mods/harness-support/windows-pi-launch.mjs';

const probe = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ spawnSync: probe }));
const shim = import.meta.filename;
const explicit = ['--plug-native-executable', process.execPath];

afterEach(() => {
  vi.unstubAllEnvs();
  probe.mockReset();
});

function packaged(version: string) {
  vi.stubEnv('PLUG', '1');
  vi.stubEnv('PLUG_CLI', process.execPath);
  probe.mockReturnValue({ status: 0, stdout: version });
}

describe('Plug Startup Instructions startup guidance', () => {
  it('counts each native program alias under exactly one integration target', () => {
    const file = new URL('../packages/default-bundle/mods/harness-support/detection.json', import.meta.url);
    const { agents } = JSON.parse(readFileSync(file, 'utf8'));
    const cases = [...agents, { id: 'omp', aliases: ['oh-my-pi'] }, { id: 'mastracode' },
      { id: 'codex', aliases: ['herdr:Codex-CLI', 'openai-codex'] }];
    for (const { id, aliases = [] } of cases) {
      const names = [id, ...aliases];
      const world = { connected: true, machines: [], terminals: names.map(app => ({
        machine: null, state: 'live', status: { app },
      })) };
      const active = startupCoverage(null, {}, world).filter((row: { liveReports: number }) => row.liveReports);
      expect(active, id).toMatchObject([{ harness: id === 'agy' ? 'antigravity-cli' : id, liveReports: names.length }]);
    }
  });

  it('separates machine reports, launcher coverage and recovery evidence', () => {
    const startup = { platform: 'win32', cliPackaged: true, automatic: [{ harness: 'pi', verifiedVersion: 'fixture' }] };
    const world = {
      connected: true, machines: [{ name: 'peer', connected: true }],
      terminals: [
        { machine: null, state: 'live', status: { app: 'herdr:Codex' } },
        { machine: null, state: 'finished', status: { app: 'codex' } },
        { machine: null, state: 'live', status: { app: 'claude-code' } },
        { machine: 'peer', state: 'live', status: { app: 'pi' } },
      ],
    };
    const rows = (machine: string | null) => startupCoverage(machine, startup, world);
    const row = (machine: string | null, name: string) =>
      rows(machine).find((entry: { harness: string }) => entry.harness === name);
    expect(row(null, 'crush')).toMatchObject({ startup: 'manual', version: null, recoveryTest: null,
      optionalStartup: null, reason: 'startup_hook_context_ignored' });
    expect(row('peer', 'crush').reason).toBe('remote_boundary');
    expect(row(null, 'gemini')).toMatchObject({ startup: 'manual', version: null, optionalStartup: null,
      reason: 'startup_hook_can_send_without_input' });
    expect(row(null, 'mastracode')).toMatchObject({ startup: 'manual', version: null,
      recoveryTest: { versions: ['0.52.3'], outcome: 'shell_only' }, reason: 'startup_hook_context_ignored' });
    expect(row('peer', 'mastracode')).toMatchObject({ reason: 'remote_boundary', recoveryTest: null });
    expect(row('peer', 'gemini').reason).toBe('remote_boundary');
    expect(row('peer', 'codex').optionalStartup).toBeNull();
    expect(row(null, 'codex')).toMatchObject({ optionalStartup: { requiresReview: true },
      startup: 'manual', liveReports: 1, version: null,
      recoveryTest: { outcome: 'shell_only' } });
    expect(row(null, 'claude')).toMatchObject({ liveReports: 1,
      recoveryTest: { version: '2.1.353', versions: ['2.1.353', '2.1.352'], outcome: 'shell_only' } });
    expect(row('peer', 'claude').recoveryTest).toBeNull();
    expect(row(null, 'pi')).toMatchObject({ liveReports: 0, version: 'fixture', versions: ['fixture'], versionSource: 'tested_launcher',
      recoveryTest: { outcome: 'conversation' } });
    expect(row('peer', 'pi')).toMatchObject({ startup: 'manual', liveReports: 1, version: null, versions: [], recoveryTest: null });
    world.machines[0].connected = false;
    expect(row('peer', 'pi').liveReports).toBeNull();
    world.connected = false;
    expect(row(null, 'codex').liveReports).toBeNull();
    startup.cliPackaged = false;
    expect(row(null, 'crush').reason).not.toBe('startup_hook_context_ignored');
    expect(row(null, 'mastracode').reason).not.toBe('startup_hook_context_ignored');
    expect(row(null, 'gemini').reason).not.toBe('startup_hook_can_send_without_input');
    startup.cliPackaged = true;
    startup.platform = 'linux';
    expect(row(null, 'crush').reason).not.toBe('startup_hook_context_ignored');
    expect(row(null, 'mastracode').reason).not.toBe('startup_hook_context_ignored');
    expect(row(null, 'gemini').reason).not.toBe('startup_hook_can_send_without_input');
    expect(row(null, 'pi').recoveryTest).toBeNull();
    expect(row(null, 'codex').optionalStartup).toBeNull();
  });

  it('uses the same introduction in the preview, prompt and instruction file', () => {
    const file = new URL('../packages/default-bundle/mods/harness-support/startup/plug.instructions.md', import.meta.url);
    expect(readFileSync(file, 'utf8').trim()).toBe(introduction);
    packaged('2.1.352 (Claude Code)');
    const args = ['--', '--continue', 'a & b', '', 'café'];
    expect(claude(shim, [...explicit, ...args])).toEqual([process.execPath, '--append-system-prompt', introduction, ...args]);
  });

  it.each(['2.1.352', '2.1.353', '2.1.354', '2.1.353-beta'])('uses exact Claude versions for %s', version => {
    packaged(version + ' (Claude Code)');
    const args = ['-p', 'Question'];
    const supported = version === '2.1.352' || version === '2.1.353';
    expect(claude(shim, [...explicit, ...args])).toEqual([
      process.execPath, ...(supported ? ['--append-system-prompt', introduction] : []), ...args,
    ]);
  });

  it('passes through resumes, custom prompts and control commands without probing', () => {
    packaged('2.1.352 (Claude Code)');
    for (const [plan, options] of [
      [claude, ['-c', '-r', '--resume=id', '--from-pr', '--append-system-prompt-file', '--system-prompt', 'auth']],
      [copilot, ['--continue', '--resume=id', '-r', '--session-id=id', '--no-custom-instructions']],
      [opencode, ['--continue', '--session=id', '-s', '--fork', 'attach']],
      [pi, ['-c', '--resume', '--session=id', '--fork', '--append-system-prompt']],
    ] as const) {
      for (const option of options) expect(plan(shim, [...explicit, option])).toEqual([process.execPath, option]);
    }
    expect(probe).not.toHaveBeenCalled();
  });

  it('limits Kilo instructions to fresh sessions and preserves explicit configuration', () => {
    packaged('7.10.0');
    vi.stubEnv('KILO_CONFIG_CONTENT', undefined);
    vi.stubEnv('KILO_BIN_PATH', undefined);
    for (const args of [['serve'], ['attach'], ['run', '--continue'], ['run', '-s123'], ['run', '--session=id'],
      ['run', '--cloud-fork'], ['run', '--attach', 'http://localhost'], ['run', '--fork'], ['run', '-c']]) {
      expect(kilo(shim, [...explicit, ...args])).toEqual([process.execPath, ...args]);
      expect(process.env.KILO_CONFIG_CONTENT).toBeUndefined();
    }
    vi.stubEnv('KILO_CONFIG_CONTENT', '{"instructions":["custom.md"]}');
    kilo(shim, explicit);
    expect(process.env.KILO_CONFIG_CONTENT).toBe('{"instructions":["custom.md"]}');
    expect(probe).not.toHaveBeenCalled();
    vi.stubEnv('KILO_CONFIG_CONTENT', undefined);
    packaged('7.10.1');
    kilo(shim, explicit);
    expect(process.env.KILO_CONFIG_CONTENT).toBeUndefined();
    packaged('7.10.0');
    for (const args of [[], ['run', 'a & b']]) {
      vi.stubEnv('KILO_CONFIG_CONTENT', undefined);
      expect(kilo(shim, [...explicit, ...args])).toEqual([process.execPath, ...args]);
      const config = JSON.parse(process.env.KILO_CONFIG_CONTENT!);
      expect(config.instructions).toHaveLength(1);
      expect(readFileSync(config.instructions[0], 'utf8').trim()).toBe(introduction);
    }
  });

  it('limits Qwen guidance to verified fresh npm launches', () => {
    const root = mkdtempSync(join(tmpdir(), 'plug-qwen-'));
    try {
      const pkg = join(root, 'node_modules', '@qwen-code', 'qwen-code');
      const entry = join(pkg, 'cli-entry.js');
      mkdirSync(pkg, { recursive: true });
      writeFileSync(join(pkg, 'package.json'), JSON.stringify({ bin: { qwen: 'cli-entry.js' } }));
      writeFileSync(entry, '');
      vi.stubEnv('QWEN_CODE_RELAUNCH_ARGS', '');
      vi.stubEnv('CLI_VERSION', '');
      for (const dir of [root, join(root, 'node_modules', '.bin')]) {
        mkdirSync(dir, { recursive: true });
        const node = join(dir, 'node.exe');
        writeFileSync(node, '');
        writeFileSync(join(dir, 'qwen.cmd'), '');
        vi.stubEnv('PATH', dir);
        packaged('0.30.6');
        expect(qwen(shim, ['-p', 'a & b'])).toEqual([node, entry, '--append-system-prompt', introduction, '-p', 'a & b']);
        probe.mockClear();
        for (const flag of ['--continue', '-r', '--resume=id', '--session-id=x', '--fork-session',
          '--system-prompt', '--append-system-prompt=mine', 'serve', 'auth', '--help']) {
          expect(qwen(shim, [flag])).toEqual([node, entry, flag]);
        }
        expect(probe).not.toHaveBeenCalled();
        packaged('0.30.7');
        expect(qwen(shim, [])).toEqual([node, entry]);
      }
      packaged('0.30.6');
      vi.stubEnv('CLI_VERSION', '0.30.6');
      probe.mockClear();
      expect(qwen(shim, [])).toHaveLength(2);
      expect(probe).not.toHaveBeenCalled();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('leaves unknown releases and missing CLI launches alone', () => {
    packaged('unverified');
    expect(claude(shim, explicit)).toEqual([process.execPath]);
    vi.stubEnv('PLUG_CLI', '');
    expect(claude(shim, explicit)).toEqual([process.execPath]);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('keeps existing configuration and avoids adding an instruction directory twice', () => {
    packaged('GitHub Copilot CLI 1.0.128.');
    vi.stubEnv('COPILOT_CUSTOM_INSTRUCTIONS_DIRS', 'first,second');
    copilot(shim, explicit);
    copilot(shim, explicit);
    const dirs = process.env.COPILOT_CUSTOM_INSTRUCTIONS_DIRS!.split(',');
    expect(dirs.slice(0, 2)).toEqual(['first', 'second']);
    expect(dirs).toHaveLength(3);
    packaged('1.19.6');
    vi.stubEnv('OPENCODE_CONFIG_CONTENT', '{"instructions":["mine.md"]}');
    opencode(shim, explicit);
    expect(process.env.OPENCODE_CONFIG_CONTENT).toBe('{"instructions":["mine.md"]}');
  });
});

it('ships an interactive child workflow with parent routing and output verification', () => {
  const guide = readFileSync(new URL('../skills/plug/SKILL.md', import.meta.url), 'utf8');
  for (const step of ['hc templates', 'HC_TERMINAL_ID', 'hc run --bg', 'codex --no-daemon',
    'hc send $parent', 'hc wait review', 'hc read --lines', 'hc kill review']) expect(guide).toContain(step);
});
