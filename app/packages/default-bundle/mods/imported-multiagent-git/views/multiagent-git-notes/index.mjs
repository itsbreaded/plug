import module0 from './main.js';
export default function createView(bindings) {
  const scope = { ...bindings, globalThis: bindings.globals, window: bindings.globals.window, localStorage: bindings.storage };
  scope.module0 = module0(scope);
  return scope.module0.default;
}
