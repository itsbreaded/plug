import fs from 'node:fs';
import path from 'node:path';
import { record } from '../shared/automation';

type StartupShim = { harness: string; executable: string; shim: string; verifiedVersion: string; verifiedVersions: string[]; nativeMechanism: string };

export class HarnessStartup {
  readonly cli: string | null;
  private readonly directory: string;
  private readonly shims: StartupShim[] = [];

  constructor(portableDir: string, configuration: string, private readonly enabled: () => boolean) {
    this.directory = path.dirname(configuration);
    const cli = path.join(portableDir, 'bin', process.platform === 'win32' ? 'plug.exe' : 'plug');
    this.cli = fs.existsSync(cli) ? cli : null;
    if (!this.cli || process.platform !== 'win32') return;
    try {
      const value = JSON.parse(fs.readFileSync(configuration, 'utf8'));
      if (!record(value) || !Array.isArray(value.windows)) return;
      for (const item of value.windows) {
        if (!record(item) || typeof item.harness !== 'string' || typeof item.verifiedVersion !== 'string' ||
            typeof item.nativeMechanism !== 'string' || typeof item.sourceExecutable !== 'string' ||
            !/^[a-zA-Z0-9-]+\.exe$/.test(item.sourceExecutable)) continue;
        const shim = path.join(portableDir, 'bin', 'harness', item.sourceExecutable);
        if (!fs.existsSync(shim)) continue;
        const additional = item.additionalVerifiedVersions ?? [];
        if (!Array.isArray(additional) || !additional.every(version => typeof version === 'string')) continue;
        this.shims.push({ harness: item.harness, verifiedVersion: item.verifiedVersion, nativeMechanism: item.nativeMechanism,
          verifiedVersions: [item.verifiedVersion, ...additional],
          executable: item.sourceExecutable.toLowerCase(), shim });
      }
    } catch {}
  }

  status() {
    return {
      platform: process.platform,
      directory: this.directory,
      skillCommand: process.platform === 'win32' ? 'plug --skill' : '"$PLUG_CLI" --skill',
      cliPackaged: Boolean(this.cli),
      automatic: this.enabled() ? this.shims.map(({ harness, verifiedVersion, verifiedVersions, nativeMechanism }) =>
        ({ harness, verifiedVersion, verifiedVersions, nativeMechanism, scope: 'fresh_local_launch' })) : [],
      fallback: 'Use the console CLI with --skill. Remote shells cannot connect back; target their machine from the local CLI.',
      reason: !this.cli ? 'portable_cli_unavailable' : !this.enabled() ? 'harness_provider_disabled' : 'other_harnesses_unverified',
    };
  }

  prepare(argv: string[] | undefined, env: Record<string, string>): string[] | undefined {
    env.PLUG = '1';
    if (!this.cli) return argv;
    env.PLUG_CLI = this.cli;
    const shims = this.enabled() ? this.shims : [];
    const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
    if (process.platform !== 'win32' && !env[pathKey]) return argv;
    env[pathKey] = [path.dirname(this.cli), ...new Set(shims.map(({ shim }) => path.dirname(shim))), env[pathKey] ?? process.env.PATH ?? '']
      .filter(Boolean).join(path.delimiter);
    const executable = argv?.[0];
    const name = executable ? path.basename(executable).toLowerCase() : '';
    const selected = shims.find((item) => item.executable === name || item.executable === `${name}.exe`);
    if (!selected || !executable) return argv;
    if (path.normalize(executable).toLowerCase() === path.normalize(selected.shim).toLowerCase()) return argv;
    const rest = argv!.slice(1);
    return path.isAbsolute(executable) ? [selected.shim, '--plug-native-executable', executable, ...rest] : [selected.shim, ...rest];
  }
}
