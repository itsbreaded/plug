import Fuse from 'fuse.js';

let index;
self.onmessage = ({ data: { files, query, request, limit } }) => {
  if (files) {
    index = new Fuse(files.map(path => ({ path, name: path.split('/').pop() })), {
      keys: [{ name: 'name', weight: 0.7 }, { name: 'path', weight: 0.3 }],
      threshold: 0.42, ignoreLocation: true,
    });
  }
  const terms = query.split(/\s+/);
  const matches = index.search({ $and: terms.map(term => ({ $or: [{ name: term }, { path: term }] })) });
  self.postMessage({ request, count: matches.length, paths: matches.slice(0, limit).map(match => match.item.path) });
};
