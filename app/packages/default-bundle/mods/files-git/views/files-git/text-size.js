export default function create(plugBindings) {
  const { ctx } = plugBindings;

  function editorView() {
    return {
      mode: ctx.getSetting('markdownMode'),
      codeSize: ctx.getSetting('codeSize'),
      previewSize: ctx.getSetting('previewSize'),
    };
  }

  function updateEditorView(key, value) {
    // Settings writes surface failures through Plug's settings notification.
    void ctx.setSetting(key, value).catch(() => {});
  }

  return { SIZE_MIN, SIZE_MAX, clampSize, editorView, updateEditorView };
}

const SIZE_MIN = 10, SIZE_MAX = 28;

export function clampSize(value, fallback) {
  const size = Number(value);
  return Number.isFinite(size) ? Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size))) : fallback;
}

const sizes = [
  { value: 'terminal', label: 'Match terminal (default)' },
  ...Array.from({ length: SIZE_MAX - SIZE_MIN + 1 }, (_, i) => ({
    value: String(i + SIZE_MIN), label: (i + SIZE_MIN) + ' px',
  })),
];

export const editorFields = [
  { key: 'codeSize', label: 'Editor and diff text size', group: 'Editor', type: 'select', default: 'terminal', options: sizes },
  { key: 'previewSize', label: 'Markdown preview text size', group: 'Editor', type: 'select', default: 'terminal', options: sizes },
  { key: 'markdownMode', label: 'Markdown in Explorer', group: 'Editor', type: 'select', default: 'Source',
    options: ['Source', 'Preview', 'Split'].map(value => ({ value, label: value === 'Source' ? 'Source (default)' : value })) },
];
