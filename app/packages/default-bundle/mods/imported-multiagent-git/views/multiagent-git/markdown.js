export default function create(plugBindings) {
const div = plugBindings.kit.div;
const image = plugBindings.kit.image;

const Scrollbar = plugBindings.base.Scrollbar;
const TextView = plugBindings.base.TextView;
const h_flex = plugBindings.base.h_flex;
const v_flex = plugBindings.base.v_flex;

const notify = plugBindings.actions.notify;
const openOverlay = plugBindings.actions.openOverlay;
const settings = plugBindings.actions.settings;
const theme = plugBindings.actions.theme;

const openExternal = plugBindings.module16.openExternal;

const loadRevisionImage = plugBindings.module15.loadRevisionImage;
const loadWorkingImage = plugBindings.module15.loadWorkingImage;

const imageExtension = plugBindings.module14.imageExtension;

const imageTarget = plugBindings.module17.imageTarget;
const revisionImagePath = plugBindings.module17.revisionImagePath;
const workingImageResolver = plugBindings.module17.workingImageResolver;

const markdownEmbeds = plugBindings.module18.markdownEmbeds;
const markdownImageParts = plugBindings.module18.markdownImageParts;

const markdownSearchParts = plugBindings.module20.markdownSearchParts;

const cleanLabel = plugBindings.module3.cleanLabel;
const message = plugBindings.module3.message;
const tip = plugBindings.module3.tip;


function isMarkdown(path) {
  return /\.(md|markdown)$/i.test(path);
}

const MAX_IMAGES = 24;

// Splitting and sanitizing a long note is more script work than one render's
// frame budget allows; the engine interrupts the render, and the panel stops
// drawing until it is fixed. That work happens once in a task instead (see
// prepareMarkdown), and the preview waits for its model. A note this short is
// cheap enough to prepare inside the render, which keeps the first frame of an
// ordinary document free of a placeholder.
const PREVIEW_SYNC_LIMIT = 20000;

function imageEmbeds(text, references) {
  return markdownEmbeds(text, references).filter(embed => !embed.wiki || imageTarget(embed.path, true));
}

const sanitizeMarkdown = plugBindings.module22.sanitizeMarkdown;


const preparedImages = new WeakMap();

// The frame an image occupies, fixed before its bytes arrive: the reading
// position must not change when a slow transfer finishes. A declared size wins;
// otherwise the frame is 16:9 at the available width, and the picture is fitted
// inside it.
function imageBox(available, width, height) {
  const maxWidth = Math.max(40, Math.round(available));
  const wantWidth = Math.max(0, Number(width) || 0);
  const wantHeight = Math.max(0, Number(height) || 0);
  let w, h;
  if (wantWidth || wantHeight) {
    w = wantWidth || Math.round(wantHeight * 16 / 9);
    h = wantHeight || Math.round(wantWidth * 9 / 16);
  } else {
    w = maxWidth;
    h = Math.round(w * 9 / 16);
  }
  const scale = Math.min(1, maxWidth / w, 620 / h);
  w = Math.round(w * scale);
  h = Math.round(h * scale);
  return { w: Math.max(24, w), h: Math.max(24, h) };
}

// markdownImageParts appends "\n\n" plus every definition it copied to each
// text part, so search can strip that suffix and match only the prose. A part
// list built without that call carries no suffix.
const referenceSuffixLength = references => references.length
  ? references.reduce((length, line) => length + line.length + 1, 1) : 0;

function previewModel(text, frontMatter, source, previous) {
  const references = [];
  const embeds = imageEmbeds(text, references);
  // A rewrite of the note must not throw away images already transferred: the
  // same attachment keeps its asset, so the preview does not collapse every
  // image to a placeholder and grow back.
  const carried = new Map((preparedImages.get(previous)?.jobs ?? []).map(job => [job.key, job.asset]));
  const historical = source?.revision != null;
  const jobs = new Map(), states = [];
  let limited = false;
  for (const embed of embeds) {
    const relative = imageTarget(embed.path, embed.wiki);
    const key = source?.path && relative
      ? historical ? revisionImagePath(source.path, relative) : `${embed.wiki}:${relative}` : null;
    let state = jobs.get(key);
    if (key && !state) {
      if (jobs.size >= MAX_IMAGES) limited = true;
      else {
        state = { key, wiki: embed.wiki, relative, asset: carried.get(key) };
        jobs.set(key, state);
      }
    }
    states.push(state);
  }
  const model = {
    input: text, frontMatter, limited, measured: previous?.measured ?? {},
    parts: embeds.length ? markdownImageParts(text, embeds, states, references) : [{ text }],
    referenceLength: embeds.length ? referenceSuffixLength(references) : 0,
  };
  preparedImages.set(model, { jobs: [...jobs.values()] });
  return model;
}

// The front matter table is part of the model, so a body that did not change
// still shows its latest keys.
function sameFrontMatter(one, two) {
  if (one === two) return true;
  if (!one || !two || one.body !== two.body || one.rows.length !== two.rows.length) return false;
  return one.rows.every((row, index) => {
    const other = two.rows[index];
    return row.key === other.key && row.value === other.value
      && row.lines.length === other.lines.length && row.lines.every((line, at) => line === other.lines[at]);
  });
}

// YAML front matter is metadata, not prose. Left in the document, its closing
// `---` line reads as a setext underline and turns the whole block into one
// heading. Split it off so the preview can draw it as a table and search the
// body with offsets that match what is actually rendered.
function splitFrontMatter(text) {
  const open = /^---[ \t]*\r?\n/.exec(text);
  if (!open) return null;
  const lines = [];
  let at = open[0].length, end = -1;
  while (at <= text.length) {
    const newline = text.indexOf("\n", at);
    const lineEnd = newline < 0 ? text.length : newline;
    const line = text.slice(at, lineEnd).replace(/\r$/, "");
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) { end = newline < 0 ? text.length : newline + 1; break; }
    lines.push(line);
    if (newline < 0) break;
    at = newline + 1;
  }
  // An opening thematic break followed by prose and a later rule is not front
  // matter: require a top-level `key:` and no top-level prose lines.
  let keys = 0;
  if (end < 0) return null;
  for (const line of lines) {
    if (!line.trim() || /^[ \t]*#/.test(line) || /^[ \t]/.test(line) || /^-[ \t]/.test(line)) continue;
    if (!/^[^\s#][^:]*?:[ \t]*.*$/.test(line)) return null;
    keys++;
  }
  if (!keys) return null;
  return { rows: frontMatterRows(lines), body: text.slice(end), bodyOffset: end };
}

function frontMatterRows(lines) {
  const rows = [];
  let row = null;
  for (const line of lines) {
    if (!line.trim() || /^[ \t]*#/.test(line)) continue;
    const match = /^([^\s#][^:]*?):(?:\s+(.*))?$/.exec(line);
    if (match) {
      row = { key: match[1], value: match[2] ?? "", lines: [] };
      rows.push(row);
    } else if (row) {
      row.lines.push(line);
    } else {
      row = { key: "", value: "", lines: [line] };
      rows.push(row);
    }
  }
  return rows.map(row => {
    const indents = row.lines.filter(line => line.trim()).map(line => /^[ \t]*/.exec(line)[0].length);
    const strip = indents.length ? Math.min(...indents) : 0;
    return { key: row.key, value: row.value, lines: row.lines.map(line => line.slice(strip)) };
  });
}

async function prepareMarkdown(text, source, previous, publish, softBreaks = false) {
  const frontMatter = splitFrontMatter(text);
  const body = sanitizeMarkdown(frontMatter?.body ?? text, softBreaks);
  const model = previous?.input === body && sameFrontMatter(previous.frontMatter, frontMatter)
    ? previous : previewModel(body, frontMatter, source, previous);
  const run = {};
  const state = preparedImages.get(model);
  state.run = run;
  const { jobs } = state;
  let active = model === previous || publish?.(model) !== false;
  if (!active || !jobs.length) return model;
  const historical = source.revision != null;
  const resolve = historical ? null : workingImageResolver(source);
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
    while (active && state.run === run && index < jobs.length) {
      const job = jobs[index++];
      // Already transferred: reopening the note resolves it again, but a poll
      // of the same document must not restate every attachment.
      if (job.asset) continue;
      let asset = null, transient = false;
      try {
        if (historical) asset = await loadRevisionImage(job.key, source.revision, source, job.asset);
        else {
          let found;
          try { found = await resolve(job.relative, job.wiki); }
          catch { continue; } // the machine is slow/unreachable: try again on a later pass
          if (found) asset = await loadWorkingImage(found.path, { root: found.root, on: source.on }, job.asset);
        }
      } catch (error) {
        // A timeout or a busy machine is not "unavailable": leave the state
        // alone and try again on a later pass. A structural failure (missing,
        // linked, too large) is reported once.
        transient = /took longer than|timed out|timeout|cannot start|unreachable|ECONN|ETIMEDOUT|ENETUNREACH/i
          .test(String(error?.message ?? error));
        // A transfer failure shouldn't replace a previously loaded image.
        if (!transient && error?.code !== "ENOENT") asset = job.asset ?? null;
      }
      if (!active || state.run !== run) return;
      if (transient) continue;
      if (job.asset === asset) continue;
      job.asset = asset;
      if (active && publish?.(model) === false) active = false;
    }
  }));
  return model;
}

function previewParts(text) {
  const references = [];
  const embeds = imageEmbeds(text, references);
  return embeds.length
    ? { parts: markdownImageParts(text, embeds, embeds.map(() => ({})), references),
      referenceLength: referenceSuffixLength(references) }
    : { parts: [{ text }], referenceLength: 0 };
}

function buildMarkdownSearch(text, prepared, softBreaks = false) {
  let frontMatter, body, parts, referenceLength;
  if (prepared) {
    frontMatter = prepared.frontMatter ?? null;
    body = prepared.input;
    parts = prepared.parts;
    referenceLength = prepared.referenceLength;
  } else {
    if (text.length > PREVIEW_SYNC_LIMIT) return { parts: [], entries: [] };
    frontMatter = splitFrontMatter(text);
    body = sanitizeMarkdown(frontMatter?.body ?? text, softBreaks);
    ({ parts, referenceLength } = previewParts(body));
  }
  return markdownSearchParts(body, parts, referenceLength,
    (prepared?.limited ? 1 : 0) + (frontMatter?.rows.length ? 1 : 0));
}

function openPreviewLink(url) {
  if (/^(https?:|mailto:)/i.test(url)) openExternal(url);
  else notify({ title: "Link blocked", body: `Only web and mail links open from a preview: ${url}`, level: "warning" });
}

// The two-column metadata table VS Code shows for YAML front matter: one row
// per top-level key, with either its scalar value or its nested YAML lines.
function frontMatterTable(id, rows, size) {
  const t = theme();
  const small = Math.max(10, Math.round(size * 0.86));
  return v_flex().id(`${id}-frontmatter`).flex_none().mb(12).rounded(7).border_1().border_color(t.border)
    .children(rows.map((row, index) => h_flex().flex_none().items_start()
      .when(index > 0, element => element.border_t_1().border_color(t.border))
      .child(v_flex().w(112).flex_none().px(10).py(6)
        .child(div().text_size(small).font_medium().text_color(t.muted).child(row.key)))
      .child(v_flex().flex_1().min_w(0).px(10).py(6).gap(2).text_size(Math.max(10, size - 1))
        .when(row.lines.length > 0, element => element.children(row.lines.map(line => div().min_w(0).child(line))))
        .when(row.lines.length === 0, element => element.child(div()
          .text_color(row.value ? t.foreground : t.muted).child(row.value || "null"))))));
}

// Until the task publishes a model, show this instead of doing the note's
// work on the render's clock (a long one would be interrupted).
function previewPending(id) {
  return v_flex().id(id).flex_1().min_h(0).min_w(0).p(12).child(message("Preparing preview…", theme()));
}

function markdownPreview(id, text, scroll, textSize, prepared, find, softBreaks = false) {
  let frontMatter, parts;
  if (prepared) {
    frontMatter = prepared.frontMatter ?? null;
    parts = find?.model?.parts ?? prepared.parts;
  } else {
    if (text.length > PREVIEW_SYNC_LIMIT) return previewPending(id);
    frontMatter = splitFrontMatter(text);
    const body = sanitizeMarkdown(frontMatter?.body ?? text, softBreaks);
    parts = find?.model?.parts ?? previewParts(body).parts;
  }
  const firstId = (prepared?.limited ? 1 : 0) + (frontMatter?.rows.length ? 1 : 0);
  const markdown = (part, index) => {
    const match = find?.active?.id === index + firstId ? find.active : null;
    const offset = part.sourceOffset ?? 0;
    const view = TextView.markdown(`${id}-${index}`, part.text).raw_html(false).selectable(true)
      .when(!!textSize, element => element.text_size(textSize))
      .on_link_click(openPreviewLink);
    if (!match) return view;
    // Matches are in visible text; highlight the Markdown span it came from.
    // A span missing from this model cannot be placed, so skip it rather than
    // treat visible offsets (shorter than the source) as Markdown offsets.
    const entry = find?.model?.entries?.find(value => value.id === match.id);
    const start = entry?.map?.[match.start], end = entry?.map?.[match.end - 1];
    if (start === undefined || end === undefined || end < start) return view;
    return view.highlight_range(offset + start, offset + end + 1, `${theme().ansi3}66`);
  };
  const fontSize = textSize || settings().font_size || 14;
  const levelIndent = fontSize * 1.4;
  const bulletBase = fontSize * 0.8;
  const bulletColor = theme().muted;
  const indented = (part, index) => {
    const view = markdown(part, index);
    const indent = Math.round((part.indent ?? 0) * levelIndent);
    return indent > 0 ? v_flex().pl(indent).min_w(0).child(view) : view;
  };
  const openFullSize = (asset, name, naturalWidth, naturalHeight, fileName) => openOverlay({
    mod: "multiagent-git-image",
    kind: "dialog",
    frame: "none",
    width: 1,
    height: 1,
    props: { path: asset.path, width: asset.width, height: asset.height, name, fileName },
  });
  const availableWidth = Math.max(40, Math.round(
    prepared?.measured.width ?? Math.max(1, (scroll?.viewport_size().width || 280) - 32)));
  const picture = ({ state, alt, width, height, file }, available, key) => {
    const asset = state?.asset;
    const label = state && asset === undefined ? "Loading image…" : "Image unavailable";
    const name = cleanLabel(alt) || file || "Image";
    // Use the real dimensions once the attachment is known: a 16:9 placeholder
    // shrinks wide screenshots and gives different pictures one frame.
    let wantWidth = width, wantHeight = height;
    if (asset?.width > 0 && asset?.height > 0) {
      if (!wantWidth) { wantWidth = asset.width; wantHeight = asset.height; }
      else if (!wantHeight) wantHeight = Math.round(wantWidth * asset.height / asset.width);
    }
    const box = imageBox(available, wantWidth, wantHeight);
    if (state && asset === null) {
      // A structural failure is a row, not an empty full-size picture frame.
      return h_flex().id(key).flex_none().w_full().max_w(box.w).px(8).py(4).gap(6).items_center()
        .rounded(6).bg(theme().raised)
        .child(tip(div().min_w(0).truncate().text_size(11.5).text_color(theme().muted), name)
          .child(`${name} · attachment unavailable`));
    }
    const naturalWidth = asset?.width > 0 ? asset.width : 1;
    const naturalHeight = asset?.height > 0 ? asset.height : 1;
    const scale = Math.min(box.w / naturalWidth, box.h / naturalHeight);
    const open = () => asset && openFullSize(asset, name, naturalWidth, naturalHeight, file);
    const shown = !asset ? null
      : naturalWidth > 1 && naturalHeight > 1
        ? image(asset.path).w(Math.max(1, Math.round(naturalWidth * scale)))
          .h(Math.max(1, Math.round(naturalHeight * scale))).accessibility_label(name)
        : image(asset.path).max_w(box.w).max_h(box.h).accessibility_label(name);
    return div().id(key).flex_none().w(box.w).h(box.h).overflow_hidden()
      .flex().items_center().justify_center()
      .when(!!asset, element => element.cursor_pointer().role("button")
        .accessibility_label(`Open ${name} at full size`)
        .hover((hovered) => hovered.opacity(0.9))
        .on_click(open)
        .on_mouse_down("right", (_event, cx) => { cx.stop_propagation(); open(); }))
      .child(shown ?? div().px(8).text_size(11.5).text_color(theme().dim)
        .child(alt ? `${label} · ${cleanLabel(alt)}` : label));
  };
  const imageRow = (image, key) => {
    const depth = Math.max(0, Number(image.depth) || 0);
    const level = Math.max(1, depth);
    const contentIndent = image.marker ? level : depth;
    const width = Math.max(40, availableWidth - Math.round(contentIndent * levelIndent));
    const content = picture(image, width, key);
    if (!image.marker) return div().pl(Math.round(depth * levelIndent)).child(content);
    const bullet = /^\d/.test(image.marker) ? image.marker : "•";
    return h_flex().items_start().pl(Math.round((level - 1) * levelIndent + bulletBase))
      .child(div().w(Math.max(1, Math.round(levelIndent - bulletBase))).flex_none()
        .text_size(fontSize).text_color(bulletColor).child(bullet))
      .child(content);
  };
  // The chunks are the scroll area's direct children in every mode: the
  // ScrollHandle can then reveal a match, and opening Find does not rebuild the
  // preview's element tree (a rebuilt tree loses the reading position).
  const children = parts.map((part, index) => (part.images
    ? v_flex().pt(4).pb(8).gap(8)
      .children(part.images.map((image, imageIndex) => imageRow(image, `${id}-image-${index}-${imageIndex}`)))
    : indented(part, index)).w_full().min_w(0).flex_none());
  const area = v_flex().id(`${id}-area`).absolute().inset_0().overflow_y_scroll().p(12)
    .when(!!scroll, (element) => element.track_scroll(scroll))
    .when(!!prepared, element => element.on_size_change((size, cx) => {
      const width = Math.max(1, Math.floor(size.width / (settings().zoom || 1)) - 32);
      if (prepared.measured.width !== width) { prepared.measured.width = width; cx.notify(); }
    }))
    .when(prepared?.limited === true, element => element.child(message(`Preview shows up to ${MAX_IMAGES} distinct images.`, theme())))
    .when(Boolean(frontMatter?.rows.length), element => element.child(frontMatterTable(id, frontMatter.rows, fontSize)))
    .children(children);
  return div().id(`${id}-scroll`).min_w(0).min_h(0).flex_1().relative().overflow_hidden()
    .child(area)
    .child(Scrollbar.vertical(`${id}-area`).mode("always").absolute().inset_0());
}

return { isMarkdown: isMarkdown, imageBox: imageBox, splitFrontMatter: splitFrontMatter, prepareMarkdown: prepareMarkdown, buildMarkdownSearch: buildMarkdownSearch, markdownPreview: markdownPreview };
}
