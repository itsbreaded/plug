export default function create(plugBindings) {
  const UI = plugBindings.ui;

  const agents = plugBindings.actions.agents;
  const closeOverlay = plugBindings.actions.closeOverlay;
  const hc = plugBindings.actions.hc;
  const notify = plugBindings.actions.notify;
  const props = () => plugBindings.props;
  const theme = plugBindings.actions.theme;

  function button(id, label, palette, onClick, primary = false) {
    return UI.h(
      'div',
      {
        'data-files-id': id,
        onClick: UI.bind((_event, cx) => {
          cx.stop_propagation();
          onClick(cx);
        }),
        style: {
          flex: 'none',
          height: 28,
          paddingInline: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 6,
          background: primary ? palette.solid : palette.raised,
          color: primary ? palette.solid_foreground : palette.foreground,
          cursor: 'pointer',
          ...{ ...{}, '--fg-hover-background': primary ? palette.solid : palette.hover },
        },
      },
      label,
    );
  }

  // Repository labels are untrusted and can contain terminal control sequences.
  function clean(value) {
    return String(value ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
      .replace(/\r/g, '');
  }

  function noteText(p) {
    return (p.notes ?? [])
      .map((note) => {
        const at = clean(
          `${note.file}:${note.startLine}${note.endLine !== note.startLine ? `-${note.endLine}` : ''}` +
            `${note.side ? ` (${note.side})` : ''}${note.group ? ` [${note.group}${note.commit ? ` ${note.commit.slice(0, 7)}` : ''}]` : ''}`,
        );
        return `${at}\n${clean(note.text)}`;
      })
      .join('\n\n');
  }

  class NotesSend {
    send(agent, cx) {
      const p = props() ?? {},
        notes = p.notes ?? [];
      if (!notes.length) return;
      const message = `Review notes for ${clean(p.root ?? 'the repository')}:\n\n${noteText(p)}`.slice(0, 200000);
      cx.spawn(async (task) => {
        try {
          const result = await hc(['send', agent.address, message]);
          try {
            if (JSON.parse(result.stdout)?.started === false) await hc(['keys', agent.address, 'enter']);
          } catch {}
          notify({
            title: 'Review notes sent',
            body: `${notes.length} note${notes.length === 1 ? '' : 's'} to ${agent.program?.name ?? agent.app ?? agent.address}`,
            level: 'success',
          });
          if (p.overlay) closeOverlay(p.overlay);
        } catch (error) {
          notify({ title: 'Could not send notes', body: String(error), level: 'error' });
        }
        task.notify();
      });
    }

    render() {
      const palette = theme(),
        p = props() ?? {},
        notes = p.notes ?? [],
        list = agents();
      const cancel = () => {
        if (p.overlay) closeOverlay(p.overlay);
      };
      return UI.h(
        'div',
        {
          'data-files-id': 'notes-send',
          style: {
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            height: '100%',
            minHeight: 0,
            background: palette.background,
            color: palette.foreground,
          },
        },
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              paddingInline: 12,
              paddingBlock: 10,
              gap: 3,
              flex: 'none',
              borderBottom: '1px solid',
              borderColor: palette.border,
            },
          },
          UI.h('div', { style: { fontSize: 13, fontWeight: 600 } }, 'Send review notes'),
          UI.h(
            'div',
            {
              style: {
                fontSize: 11,
                color: palette.muted,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
              },
            },
            `${notes.length} note${notes.length === 1 ? '' : 's'} · ${p.root ?? ''}`,
          ),
        ),
        !list.length
          ? UI.h(
              'div',
              { style: { paddingInline: 12, paddingBlock: 10, color: palette.muted } },
              'No agents are running.',
            )
          : null,
        !notes.length
          ? UI.h(
              'div',
              { style: { paddingInline: 12, paddingBlock: 10, color: palette.muted } },
              'No notes to send.',
            )
          : null,
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              flex: '1 1 0%',
              minHeight: 0,
              padding: 8,
              gap: 3,
              overflowY: 'auto',
            },
          },
          list.map((agent) =>
            UI.h(
              'div',
              {
                'data-files-id': `note-agent-${agent.address}`,
                onClick: UI.bind((_event, cx) => this.send(agent, cx)),
                style: {
                  display: 'flex',
                  paddingInline: 8,
                  paddingBlock: 7,
                  gap: 8,
                  alignItems: 'center',
                  borderRadius: 6,
                  cursor: 'pointer',
                  ...{ ...{}, '--fg-hover-background': palette.hover },
                },
              },
              UI.h(
                'div',
                { style: { flex: '1 1 0%', minWidth: 0 } },
                UI.h(
                  'div',
                  { style: { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' } },
                  agent.program?.name ?? agent.app ?? 'Agent',
                ),
                UI.h(
                  'div',
                  {
                    style: {
                      fontSize: 10.5,
                      color: palette.muted,
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                    },
                  },
                  `${agent.space_name} · ${agent.tab_name}`,
                ),
              ),
              UI.h('div', { style: { flex: 'none', fontSize: 10.5, color: palette.muted } }, agent.status),
            ),
          ),
        ),
        UI.h(
          'div',
          {
            style: {
              display: 'flex',
              flex: 'none',
              paddingInline: 8,
              paddingBlock: 8,
              gap: 6,
              justifyContent: 'flex-end',
            },
          },
          button('notes-cancel', 'Cancel', palette, cancel),
        ),
      );
    }
  }

  return { default: NotesSend };
}
