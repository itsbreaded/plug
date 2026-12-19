// Chromium skips font faces declared inside an editor shadow root.
let icons;
export function editorStyles(css, doc = document) {
  if (!icons && ![...document.fonts].some(font => font.family === 'codicon')) {
    const source = css.match(/@font-face\{font-family:codicon;[^}]*?src:(url\([^)]+\))/)?.[1];
    if (source) {
      icons = new FontFace('codicon', source);
      document.fonts.add(icons);
      icons.load().catch(error => console.warn('Files & Git icons unavailable', error));
    }
  }
  if (icons && doc !== document) doc.fonts.add(icons);
  return css;
}

const workers = new Set();
let generation = 0;

export async function createWorker(name) {
  const current = generation;
  const { default: code } = await import('./generated/' + name + '.worker.js');
  if (current !== generation) throw new Error('Files & Git was unloaded');
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    const worker = new Worker(url, { name: 'files-git-' + name });
    const terminate = worker.terminate.bind(worker);
    worker.terminate = () => {
      workers.delete(worker);
      terminate();
    };
    workers.add(worker);
    return worker;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const localEnvironment = {
  getWorker(_module, label) {
    if (label === 'javascript' || label === 'typescript') return createWorker('typescript');
    return createWorker(label === 'json' ? 'json' : 'editor');
  },
};

export function disposeWorkers() {
  generation++;
  if (icons) document.fonts.delete(icons);
  icons = null;
  for (const worker of workers) worker.terminate();
}
