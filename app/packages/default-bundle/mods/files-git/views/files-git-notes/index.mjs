import create from './main.js';

export default function createView(bindings) {
  return create({ ...bindings, localStorage: bindings.storage }).default;
}
