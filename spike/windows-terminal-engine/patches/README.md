# herdr-core OSC 5522 patch (spike verification)

> **Out of scope (2026-12-16):** the experimental herdr-core OSC 5522 patch in this directory is **rejected and is not part of the recommended path**. herdr-core is never patched or forked (D-025). herdr-app 0.1.23 already sends images through stock herdr-core without OSC 5522; Plug uses the herdr-app clipboard/image mechanism (local empty bracketed-paste cue; remote `terminal.put` temp-file path paste), verified locally and over SSH in `specs/research/plug-app-verification.md`. The patch text is kept only as historical spike evidence.

`herdr-core-osc5522.patch` is the smallest core change found by the spike for
`herdr-core 0.1.23` (`74d904e41df36f1470cdd4cbf9c8442e0b76064d`). Without it,
the core's internal libghostty-vt screen answers a program's
`OSC 5522;type=read...` clipboard request with `status=EPERM`, racing ahead of
the viewer that can actually read the clipboard.

What the patch does:

- `crates/ghostty-vt/src/lib.rs`: adds `Terminal::split_responses_after(keep)`
  so the relay can take only the screen replies produced for an OSC 5522 read.
- `crates/herdr-core/src/relay.rs`: detects program OSC 5522 read requests,
  forwards the request to viewers, and holds the screen's reply. With a viewer
  attached (`answering == true`) the held screen EPERM is dropped and the viewer
  answers; with no viewer the held EPERM is still returned to the program
  (existing fallback preserved). Adds a unit test for both cases.

The spike verified the patched binary with:

- fake program + attached viewer: program receives only the viewer's
  `status=OK/DATA/DONE`, no EPERM;
- stock OMP 19.7.0: explicit focused paste via OSC 5522 shows the screenshot
  thumbnail and transcript pixels, model request includes image bytes, blurred
  paste serves nothing, and no clipboard bytes are read before explicit paste;
- unpatched core 0.1.23 still reproduces `Enhanced paste failed: EPERM`.

## Build steps (Windows)

```sh
# Run from the Plug repository root in Git Bash with Zig 0.16 on PATH.
plug_root="$PWD"
work=$(mktemp -d)
git clone https://github.com/herdrdev/herdr-core.git "$work/herdr-core-src"
cd "$work/herdr-core-src"
git checkout 74d904e41df36f1470cdd4cbf9c8442e0b76064d
git submodule update --init --depth 1
git apply "$plug_root"/spike/windows-terminal-engine/patches/herdr-core-osc5522.patch
# Zig 0.16 is required by crates/ghostty-vt/build.rs.
export ZIG="$(command -v zig)"
cargo build --release --bin herdr-core
# herdr-core needs its bundled ConPTY helpers beside the executable.
cp -r "$LOCALAPPDATA/Programs/herdr-core/conpty" target/release/
```

Run the spike with the patched core (it still refuses default/unverified endpoints):

```sh
cd "$plug_root"/spike/windows-terminal-engine
node runner.mjs osc5522 --engines=ghostty \
  --hc-bin="$work/herdr-core-src"/target/release/herdr-core.exe
```

The patch is a proposal for upstream/core review, not applied to the installed
`hc 0.1.23` or to reference repositories.
