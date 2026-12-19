const general = [
  ['enabled', 'Enable notifications'],
  ['inApp', 'In-app notifications', 'When Plug is focused'],
  ['desktop', 'Desktop notifications', 'When Plug is in the background'],
  ['suppressFullscreen', 'Hide alerts during fullscreen apps'],
  ['respectDnd', 'Respect Windows Do Not Disturb'],
  ['private', 'Hide notification details', 'Replace titles and messages with “Plug notification”'],
];
const behavior = [
  ['focused', 'Notify for the focused pane'],
  ['group', 'Group repeated notifications'],
  ['sticky', 'Keep attention alerts until dismissed'],
  ['dismissFocus', 'Dismiss when the source pane gets focus'],
];
const fields = [
  ['display', 'Display'],
  ['size', 'Size', [['compact', 'Compact'], ['standard', 'Standard'], ['large', 'Large']]],
  ['animation', 'Animation', [['slide', 'Slide and fade'], ['fade', 'Fade'], ['none', 'None']]],
  ['duration', 'Duration', [3, 5, 7, 10, 15, 30].map(n => [n, n + ' seconds'])],
  ['limit', 'Maximum visible', [1, 2, 3, 4, 5, 6].map(n => [n, String(n)])],
];
const corners = [['top-left','Top left'], ['top-right','Top right'], ['bottom-left','Bottom left'], ['bottom-right','Bottom right']];
const pause = ['pauseHover', 'Pause dismissal on hover'];
const id = key => 'plug-note-' + key;

export function notificationSearch(setting) {
  return [...general, ...fields, pause, ...behavior, ['position', 'Position'], ['test', 'Send test notification']]
    .map(([key, title, hint]) => setting('notifications', title, typeof hint === 'string' ? hint : 'Notification preferences',
      ({ position: 'corner placement', display: 'monitor screen cursor', private: 'privacy', test: 'preview desktop',
        duration: 'timeout seconds', respectDnd: 'dnd', limit: 'stack count', sticky: 'persistent blocked' })[key],
      '#' + id(key) + (key === 'position' ? ' input:checked' : '')));
}

export const notificationCss = `
.plug-notes-page .plug-hint { display:block; }
.plug-notes-page .plug-appearance-row { min-height:36px; padding:7px 12px; line-height:1.4; }
.plug-notes-page .plug-appearance-row span { min-width:0; overflow-wrap:anywhere; }
.plug-notes-page .plug-appearance-row:has(input:disabled) { opacity:1; }
.plug-notes-page .plug-appearance-row input:disabled { opacity:.45; cursor:default; }
.plug-notes-page .plug-appearance-row input:enabled { cursor:pointer; }
.plug-note-pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); border-block:1px solid var(--plug-border); }
.plug-note-pair + .plug-note-pair { border-top:0; }
.plug-note-pair .plug-appearance-row + .plug-appearance-row { border-top:none; border-left:1px solid var(--plug-border); }
.plug-note-options { padding:12px; display:grid; gap:10px 16px; grid-template-columns:minmax(124px, 31%) minmax(0,1fr); }
.plug-note-screen { display:grid; align-content:start; justify-items:center; gap:6px; }
.plug-note-monitor { display:grid; grid-template-columns:1fr 1fr; gap:6px; width:100%; max-width:182px; aspect-ratio:1.75; background:var(--plug-background); padding:7px; border-radius:8px; border:1px solid var(--plug-border); }
.plug-note-monitor label { display:grid; cursor:pointer; border-radius:5px; }
.plug-note-monitor label:hover { background:var(--plug-hover); }
.plug-note-monitor input { appearance:none; cursor:pointer; margin:4px; width:70%; min-width:27px; height:16px; border-radius:4px; border:1px dashed var(--plug-muted); }
.plug-note-monitor label:nth-child(even) input { justify-self:end; }
.plug-note-monitor label:nth-child(n+3) input { align-self:end; }
.plug-note-monitor input:checked { background:var(--plug-accent); border-color:transparent; display:flex; align-items:center; gap:4px; padding:0 5px; }
.plug-note-monitor input:checked::before,.plug-note-monitor input:checked::after { content:''; background:var(--plug-background); border-radius:4px; width:6px; height:6px; }
.plug-note-monitor input:checked::after { height:2px; flex:1; }
.plug-note-monitor input:focus-visible { outline:2px solid var(--plug-accent); outline-offset:3px; }
.plug-note-selects { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px 12px; font-size:12px; }
.plug-note-selects label { display:grid; gap:5px; min-width:0; }
.plug-note-selects label:first-child { grid-column:1/-1; }
.plug-note-options + label { border-top:1px solid var(--plug-border); }
.plug-notes-page .plug-note-event { display:grid; grid-template-columns:minmax(0,1fr) 54px 54px minmax(135px,32%); gap:8px; cursor:default; }
.plug-note-event > input,.plug-note-event > span { justify-self:center; }
.plug-note-event label { min-width:0; overflow-wrap:anywhere; }
.plug-note-event .plug-select { width:100%; flex:1; }
.plug-note-event .plug-btn { padding:6px; min-width:30px; }
.plug-note-sound { display:flex; gap:5px; min-width:0; }
.plug-notes-page .plug-note-head { color:var(--plug-muted); font-size:11px; min-height:28px; }
.plug-notes-page summary { font-weight:600; font-size:12px; padding:5px 2px; }
@container (max-width:460px) {
  .plug-note-pair, .plug-note-options { grid-template-columns:minmax(0,1fr); }
  .plug-note-pair .plug-appearance-row + .plug-appearance-row { border-left:0; border-top:1px solid var(--plug-border); }
  .plug-note-screen { grid-template-columns:minmax(114px,44%) 1fr; align-items:center; justify-items:start; gap:6px 16px; }
  .plug-note-monitor { grid-row:1/3; }
  .plug-note-screen strong { align-self:end; }
  .plug-note-screen .plug-hint { align-self:start; }
  .plug-notes-page .plug-note-event { grid-template-columns:minmax(0,1fr) 50px 50px; }
  .plug-note-event .plug-note-sound { grid-column:1/-1; }
  .plug-note-event .plug-select { max-width:none; }
  .plug-note-head > div:last-child { display:none; }
}
@container (max-width:285px) {
  .plug-note-selects { grid-template-columns:minmax(0,1fr); }
}
`;

export function notificationPage(api, { Select, SettingsRow, Button }) {
  const { React, html } = api;
  return function Notifications({ settings, events }) {
    const prefs = settings.notifications;
    const save = changes => api.setSettings({ notifications: changes });
    const [screens, setScreens] = React.useState([]);
    React.useEffect(() => {
      let live = true;
      const update = () => api.notificationDisplays().then(rows => { if (live) setScreens(rows); });
      void update();
      window.addEventListener('focus', update);
      return () => { live = false; window.removeEventListener('focus', update); };
    }, []);
    const displays = [['window','Plug’s display'], ['primary','Primary display'], ['cursor','Display under pointer'],
      ...screens.map(({id,label}, i) => [id, (i+1) + ' · ' + label])];
    if (!displays.some(([key]) => key === prefs.display)) displays.push([prefs.display,'Disconnected · using Plug’s display']);
    const toggle = ([key, label, hint]) => html`<${SettingsRow} key=${key}>
      <span>${label}${hint && html`<span className="plug-hint">${hint}</span>`}</span>
      <input type="checkbox" id=${id(key)} checked=${prefs[key]} onChange=${e => save({[key]:e.currentTarget.checked})} />
    <//>`;
    const eventRow = ([key, label]) => {
      const selected = api.notificationSound(key);
      const preview = () => api.previewNotificationSound(selected).catch(error =>
        api.notify({ title:'Cannot preview sound', body:error.message, tone:'error' }));
      return html`<div className="plug-appearance-row plug-note-event" key=${key}>
        <label htmlFor=${'plug-sound-'+key}>${label}</label>
        ${['inApp','desktop'].map(channel => html`<input type="checkbox" key=${channel}
          aria-label=${label + (channel === 'inApp' ? ' in app' : ' on desktop')}
          checked=${prefs.events[key]?.[channel] !== false} disabled=${!prefs.enabled || !prefs[channel]}
          onChange=${e => save({events:{[key]:{[channel]:e.currentTarget.checked}}})} />`)}
        <div className="plug-note-sound">
          <${Select} id=${'plug-sound-'+key} value=${selected} aria-label=${label+' sound'}
            onChange=${e => api.setSettings({sounds:{events:{[key]:e.currentTarget.value}}})}>
            ${api.notificationSounds.map(name => html`<option key=${name} value=${name}>${name}</option>`)}
          <//>
          <${Button} aria-label=${'Preview '+label} title="Preview sound" disabled=${selected==='Silent'} onClick=${preview}>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2.5v11L13 8Z"/></svg>
          <//>
        </div>
      </div>`;
    };
    return html`<div className="plug-settings-page plug-notes-page">
      <section>
        <h3>General <${Button} id=${id('test')} onClick=${() => api.testNotification()}>Send test notification<//></h3>
        <div className="plug-appearance-group">
          ${toggle(general[0])}
          <div className="plug-note-pair">${general.slice(1,3).map(toggle)}</div>
          <div className="plug-note-pair">${general.slice(3,5).map(toggle)}</div>
          ${toggle(general[5])}
        </div>
      </section>
      <section>
        <h3>Appearance & placement</h3>
        <div className="plug-appearance-group">
          <div className="plug-note-options">
            <div className="plug-note-screen">
              <div className="plug-note-monitor" role="radiogroup" aria-label="Position" id=${id('position')}>
                ${corners.map(([value,label]) => html`<label key=${value} title=${label}>
                  <input type="radio" name="plug-corner" aria-label=${label} value=${value} checked=${prefs.position===value}
                    onChange=${() => save({position:value})} />
                </label>`)}
              </div>
              <strong>${corners.find(([key])=>key===prefs.position)[1]}</strong>
              <span className="plug-hint">Choose a corner</span>
            </div>
            <div className="plug-note-selects">
              ${fields.map(([key,label,items]) => html`<label key=${key}>${label}
                <${Select} value=${prefs[key]} id=${id(key)} onChange=${e => save({[key]:typeof prefs[key]==='number' ? Number(e.currentTarget.value) : e.currentTarget.value})}>
                  ${(items || displays).map(([value,name]) => html`<option key=${value} value=${value}>${name}</option>`)}
                <//>
              </label>`)}
            </div>
          </div>
          ${toggle(pause)}
        </div>
      </section>
      <section>
        <h3>Events & sounds</h3>
        <div className="plug-appearance-group">
          <${SettingsRow}><span>Notification sounds<span className="plug-hint">Play once for desktop alerts</span></span>
            <input id="plug-notification-sounds" type="checkbox" checked=${settings.sounds.enabled}
              onChange=${e => api.setSettings({ sounds:{ enabled:e.currentTarget.checked } })} />
          <//>
          <div className="plug-appearance-row plug-note-event plug-note-head">
            <div>Event</div><span>In app</span><span>Desktop</span><div>Sound</div>
          </div>
          ${events.map(eventRow)}
        </div>
      </section>
      <details><summary>Behavior</summary><div className="plug-appearance-group">${behavior.map(toggle)}</div></details>
    </div>`;
  };
}
