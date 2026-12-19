import { parse } from 'smol-toml';
import { initSync } from 'rregex';
import wasm from 'rregex/lib/rregex.wasm';
import { compileManifests, parseCatalog, remoteRules } from './detection.mjs';

initSync({ module: wasm });

self.onmessage = ({data}) => {
  if (data.validateOnly) {
    const { agents } = data;
    self.onmessage = ({data: {id, program, input}}) => {
      let value = null;
      try {
        if (program === 'catalog') value = parseCatalog(agents, input, parse);
        else {
          remoteRules(agents.find(agent => agent.id === input.id), input.text, parse, input.previous);
          value = true;
        }
      } catch { /* Keep untrusted input and parse diagnostics inside this worker. */ }
      postMessage({id, value});
    };
    postMessage({id:0,value:true});
    return;
  }
  const engine = compileManifests(data.agents, data.overrides, parse, data.remote);
  self.onmessage = ({data}) => postMessage({id:data.id, value:engine.detect(data.program, data.input)});
  postMessage({id:0,value:{ manifests:engine.manifests, names:engine.names }});
};
