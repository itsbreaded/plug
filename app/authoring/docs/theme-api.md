# Theme API

Start with `.plug/templates/theme/midnight.json`. The file stem is its ID. `name` is its display label. Use `.plug/schemas/theme.schema.json` for editor assistance. The renderer makes the final check.

Required colors are background, foreground, muted, dim, border, chrome, surface, raised, hover, selected, accent, working, blocked, done, danger and warning. Supply `ansi` in normal then bright order (at least 16 colors, first 16 used). Accepted forms are 3/4/6/8-digit hex, transparent and browser-valid rgb()/rgba(). Use six-digit hex for reliable terminal colors. The cursor normally follows accent.

Each required color maps to `--plug-<name>`. ANSI uses `--plug-ansi-0` through `--plug-ansi-15`. Optional `selectionBg` sets `--term-selection-bg`. Optional scrollbar and scrollbarHover derive from foreground, resize and resizeHover from border and accent. Their hover variables end in `-hover`. Also available are shadow, scrim, colorScheme (light/dark) and workingIndicator (spinner/pulse).

An optional terminalBackground can be plain, gradient (six-digit hex from/to) or image (local PNG/JPEG path and fit). Supply opacity from 0 to 1 for artwork. Image fits include app, span, cover, contain, stretch and tile. Explicit appearance preferences take precedence. Match background and saved adjustments can alter the visible colors. Check those before debugging a token. Test text, focus, status colors, a selection, a modal and a detached view.
