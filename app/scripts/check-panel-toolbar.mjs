import assert from 'node:assert/strict';

// Exercise the consumer's real CSS cascade, including local overrides.
export async function checkPanelToolbar(cdp, selector, actions) {
  const result = await cdp.evaluate(`(() => {
    const bar = document.querySelector(${JSON.stringify(selector)});
    const row = getComputedStyle(bar);
    const controls = ${JSON.stringify(actions)}.map(action => {
      const button = bar.querySelector('[data-panel-icon="' + action + '"]').closest('button');
      const style = getComputedStyle(button);
      return [action,button.offsetWidth,button.offsetHeight,style.backgroundColor,style.borderTopColor,
        !!button.getAttribute('aria-label'),button.classList.contains('danger')];
    });
    return { row:[bar.offsetHeight,row.columnGap,row.paddingInlineStart,row.borderBottomWidth], controls };
  })()`);
  assert.deepEqual(result.row,[34,'4px','8px','0px']);
  const clear = 'rgba(0, 0, 0, 0)';
  assert.deepEqual(result.controls,actions.map(action => [action,26,26,clear,clear,true,action === 'close']));
}
