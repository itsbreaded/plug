import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

// Use the installed Pi or OMP CLI with a loopback model and disposable sessions.
export async function piProvider(run, harness, reply) {
  const agent = path.join(run.runDir, harness + '-agent');
  const sessions = path.join(agent, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  run.env.PI_CODING_AGENT_DIR = agent;
  run.env.PI_CODING_AGENT_SESSION_DIR = sessions;
  run.env.OMP_SKIP_SETUP = '1';

  const messages = [];
  const server = http.createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/v1/chat/completions');
      let data = '';
      for await (const chunk of req) data += chunk;
      const body = JSON.parse(data);
      messages.push(JSON.stringify(body.messages));
      const response = reply(body.messages);
      const choice = { index: 0, finish_reason: 'stop' };
      const common = { id: 'plug-fixture', model: 'fixture', created: 1 };
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        for (const item of [
          { ...choice, finish_reason: null, delta: { role: 'assistant', content: response } },
          { ...choice, delta: {} },
        ]) res.write(`data: ${JSON.stringify({ ...common, choices: [item] })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ...common, choices: [{ ...choice, message: { role: 'assistant', content: response } }],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        }));
      }
    } catch {
      res.writeHead(400).end();
    }
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  const model = { id: 'fixture', name: 'Fixture', reasoning: false, contextWindow: 16000, maxTokens: 512 };
  if (harness === 'pi') {
    fs.writeFileSync(path.join(agent, 'models.json'), JSON.stringify({
      providers: { 'plug-fixture': { baseUrl, apiKey: 'local-fixture', api: 'openai-completions', models: [model] } },
    }));
  } else {
    fs.writeFileSync(path.join(agent, 'models.yml'), [
      'providers:', '  plug-fixture:', `    baseUrl: ${baseUrl}`, '    apiKey: local-fixture', '    api: openai-completions',
      '    models:', ...Object.entries(model).map(([key, value], index) => `      ${index === 0 ? '- ' : '  '}${key}: ${value}`),
    ].join('\n') + '\n');
    fs.writeFileSync(path.join(agent, 'config.yml'), [
      'setupVersion: 3', 'startup:', '  setupWizard: false', '  checkUpdate: false', '  advisor:', '  enabled: false',
      'modelRoles:', '  default: plug-fixture/fixture', '',
    ].join('\n'));
  }
  return { agent, server, messages, sessions };
}
