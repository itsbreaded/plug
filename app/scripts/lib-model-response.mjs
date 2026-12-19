// Minimal streaming replies for the isolated native CLI fixtures.
export function replyCodex(response) {
  const item = { id: 'msg_fixture', type: 'message', role: 'assistant', status: 'completed',
    content: [{ type: 'output_text', text: 'Fixture received.', annotations: [] }] };
  const envelope = { id: 'resp_fixture', object: 'response', created_at: 1,
    model: 'fixture-model', output: [item], status: 'completed',
    usage: { input_tokens: 100, output_tokens: 4, total_tokens: 104 } };
  const events = [
    { type: 'response.created', response: { ...envelope, status: 'in_progress', output: [] } },
    { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } },
    { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: 'Fixture received.' },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: envelope },
  ];
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
}

export function replyClaude(res, model) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const event = (type, fields) => res.write('event: ' + type + '\n' + 'data: ' + JSON.stringify({ type, ...fields }) + '\n\n');
  event('message_start', { message: { id: 'msg_fixture', role: 'assistant', type: 'message', model,
    content: [], usage: { input_tokens: 8, output_tokens: 0 } } });
  event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
  event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Fixture reply.' } });
  event('content_block_stop', { index: 0 });
  event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } });
  event('message_stop', {});
  return res.end();
}
