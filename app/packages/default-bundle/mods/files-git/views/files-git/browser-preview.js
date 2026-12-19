// Keep saved HTML isolated from the renderer and its host APIs.
export default function create({ ctx, preview }) {
  const h = ctx.React.createElement;
  const { show, error, close } = preview;
  return { browserPreviewMethods: {
    openBrowserPreview(doc) {
      if (doc.conflict || this.dirty(doc))
        return error(Error('Resolve conflicts and save before previewing.'));
      if (typeof doc.original !== 'string') return error(Error('Wait for the HTML file to load.'));
      show(
        'Static HTML preview · Scripts and external resources disabled',
        h('iframe', {
          sandbox: '',
          title: 'Static HTML preview',
          style: { border: 0, width: '100%', height: '80%', background: 'white' },
          srcDoc:
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\">" +
            doc.original,
        }),
      );
    },
    closeBrowserPreview() {
      close();
    },
  } };
}
