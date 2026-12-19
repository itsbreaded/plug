export default function create(plugBindings) {
const INDENT = 13;
// Working-tree file groups, in the order the Source Control list shows them.
const WORKING_GROUP_KEYS = ["conflicts", "staged", "changes", "unpushed"];

function changeRows(group, files, tree, closed) {
  const fileRow = (file, depth, parent) => {
    const split = file.path.lastIndexOf("/");
    return { id: `${group}-${file.path}`, group, file, parent, depth,
      label: file.path.slice(split + 1), directory: tree || split < 0 ? "" : file.path.slice(0, split) };
  };
  if (!tree) return files.map(file => fileRow(file, 0, group));

  const root = { folders: new Map(), files: [] };
  for (const file of files) {
    const names = file.path.split("/");
    names.pop();
    let folder = root;
    let path = "";
    for (const name of names) {
      path = path ? `${path}/${name}` : name;
      if (!folder.folders.has(name)) {
        folder.folders.set(name, { label: name, id: `${group}:folder:${path}`, group,
          folderPath: path, folders: new Map(), files: [] });
      }
      folder = folder.folders.get(name);
    }
    folder.files.push(file);
  }

  const rows = [];
  const visit = (folder, depth, parent) => {
    for (const child of Array.from(folder.folders.values()).sort((a, b) => a.label.localeCompare(b.label))) {
      rows.push({ id: child.id, label: child.label, folder: true, group, folderPath: child.folderPath, depth, parent });
      if (!closed.has(child.id)) visit(child, depth + 1, child.id);
    }
    for (const file of folder.files.sort((a, b) => a.path.localeCompare(b.path))) {
      rows.push(fileRow(file, depth, parent));
    }
  };
  visit(root, 0, group);
  return rows;
}

return { INDENT: INDENT, WORKING_GROUP_KEYS: WORKING_GROUP_KEYS, changeRows: changeRows };
}
