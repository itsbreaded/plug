const colored = new Set(['amp', 'antigravity', 'claude', 'codex', 'kimi', 'kiro', 'pig']);

function mark(h, src, props, size, color) {
  if (color) return h('img', { ...props, src, width: size, height: size, alt: '' });
  return h('span', {
    ...props, 'aria-hidden': true,
    style: {
      display: 'block', width: size, height: size, backgroundColor: 'currentColor',
      mask: `url("${src}") center / contain no-repeat`,
    },
  });
}

export function programIcon(h, icon, size = 14) {
  return mark(h, `./harness-icons/${icon}.svg`, {
    className: 'plug-program-icon', 'data-program-icon': icon,
  }, size, colored.has(icon));
}

const filenames = new Map(Object.entries({
  'package.json': 'npm', 'package-lock.json': 'npm', '.npmrc': 'npm',
  'yarn.lock': 'yarn', 'pnpm-lock.yaml': 'pnpm', 'bun.lock': 'bun',
  'cargo.toml': 'cargo', 'cargo.lock': 'cargo', 'go.mod': 'go', 'go.sum': 'go',
  'pyproject.toml': 'python', 'requirements.txt': 'python', 'poetry.lock': 'poetry',
  'uv.lock': 'uv', 'composer.json': 'composer', 'pom.xml': 'mvn',
  '.gitignore': 'git', '.gitattributes': 'git', '.gitmodules': 'git', '.gitconfig': 'git',
  'cmakelists.txt': 'cmake', makefile: 'make', gnumakefile: 'make',
  dockerfile: 'docker', 'docker-compose.yml': 'docker', 'docker-compose.yaml': 'docker',
  'compose.yaml': 'docker', '.dockerignore': 'docker', 'nginx.conf': 'nginx',
  'deno.json': 'deno', 'biome.json': 'biome', 'turbo.json': 'turbo',
  'vercel.json': 'vercel', 'netlify.toml': 'netlify', 'wrangler.toml': 'wrangler',
  'tsconfig.json': 'tsc', '.prettierrc': 'prettier', '.eslintrc': 'eslint',
}));

const extensions = new Map();
for (const [icon, suffixes] of Object.entries({
  tsc: 'ts tsx cts mts', node: 'js jsx mjs cjs', json: 'json jsonc json5 jsonl',
  python: 'py pyi pyw', jupyter: 'ipynb', cargo: 'rs', go: 'go', zig: 'zig',
  dotnet: 'cs csproj fs fsproj sln vb vbproj', java: 'java jar', kotlin: 'kt kts',
  shell: 'sh bash zsh fish ps1 psm1 bat cmd', ruby: 'rb', php: 'php', perl: 'pl pm',
  lua: 'lua', julia: 'jl', scala: 'scala', swift: 'swift', dart: 'dart', astro: 'astro',
  r: 'r rmd', erl: 'erl', ocaml: 'ml mli', ghci: 'hs', iex: 'ex exs',
  terraform: 'tf tfvars', gradle: 'gradle', prisma: 'prisma', cmake: 'cmake',
  nix: 'nix', sqlite3: 'sqlite sqlite3', vim: 'vim', git: 'diff patch',
  markdown: 'md mdx markdown', text: 'txt log rst',
  image: 'svg png jpg jpeg webp bmp gif ico avif',
  code: 'html htm xml css scss sass less vue svelte c h cpp hpp sql yaml yml toml',
})) {
  for (const ext of suffixes.split(' ')) extensions.set(ext, icon);
}

export function fileIconName(path) {
  const name = path?.split(/[\\/]/).pop().toLowerCase() || '';
  const config = /^(vite|vitest|jest|webpack|eslint|prettier|next|nuxt|astro)\.config\.[cm]?[jt]s$/.exec(name);
  if (config) return config[1];
  if (name.startsWith('dockerfile.')) return 'docker';
  const dot = name.lastIndexOf('.');
  return filenames.get(name) || (dot > 0 && extensions.get(name.slice(dot + 1))) || 'file';
}

export function fileIcon(h, path) {
  const icon = fileIconName(path);
  const folder = icon === 'shell' ? 'harness-icons' : 'file-icons';
  return mark(h, `./${folder}/${icon}.svg`, { 'data-file-icon': icon }, '100%', false);
}
