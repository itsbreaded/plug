// Use the same TypeScript parser and module resolver as Monaco, off the UI thread.
// Return candidate paths only. The workspace validates each read on its own machine.
import { initialize, TypeScriptWorker, ts } from 'monaco-editor/languages/features/typescript/ts.worker.js';

class WorkspaceWorker extends TypeScriptWorker {
  async importCandidates(resource) {
    const text = await this.getScriptText(resource);
    if (!text) return [];
    const { importedFiles } = ts.typescript.preProcessFile(text, true, true);
    const imports = new Set(importedFiles.map(file => file.fileName).filter(name => /^\.\.?\//.test(name)));
    return [...imports].slice(0, 20).map(name => {
      const candidates = [];
      ts.typescript.resolveModuleName(name, resource, this.getCompilationSettings(), {
        fileExists(path) {
          if (/\.[cm]?[jt]sx?$/.test(path)) candidates.push(path);
          return false;
        },
        readFile: () => undefined,
      });
      return candidates;
    });
  }
}
self.onmessage = () => initialize((ctx, data) => new WorkspaceWorker(ctx, data));
