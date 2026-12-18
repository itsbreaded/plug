// Fictional terminal sessions for the README. No network, credentials or real agents.
const [, , scene, app, state, title] = process.argv;
const color = (n, s) => '\x1b[38;5;' + n + 'm' + s + '\x1b[0m';
const aqua = s => color(80, s), blue = s => color(111, s), green = s => color(120, s);
const muted = s => color(246, s), gold = s => color(222, s), purple = s => color(183, s);
const check = green('✓');
const scenes = {
  code: [
    purple('◆  Atlas') + muted('  /  route planner'),
    '',
    blue('› ') + 'Keep the map responsive while searching.',
    '  Cancel stale requests and add a test.',
    '',
    muted('  Read  ') + 'src/search/routes.ts',
    muted('  Read  ') + 'src/search/routes.test.ts',
    '',
    '  The old request can finish after a new',
    '  one and replace the selected route.',
    '  I’ll cancel it when the query changes.',
    '',
    aqua('  Edited ') + 'src/search/routes.ts   ' + green('+5 ') + color(210, '−1'),
    '',
    muted('  18  ') + 'async function search(query: string) {',
    color(210, '  19 −  const data = await routes(query)'),
    green('  19 +  pending?.abort()'),
    green('  20 +  pending = new AbortController()'),
    green('  21 +  const data = await routes(query, {'),
    green('  22 +    signal: pending.signal'),
    green('  23 +  })'),
    muted('  24  ') + '  return data.matches',
    muted('  25  ') + '}',
    '',
    '  ' + check + ' Updated the route search handler',
    '  ' + check + ' Added an out-of-order response test',
    '',
    gold('  ● ') + 'Checking keyboard navigation…',
    '',
    muted('  ──────────────────────────────────────────'),
    blue('  › ') + muted('Send a follow-up'),
    muted('  ──────────────────────────────────────────'),
    muted('  ? for shortcuts') + '             ' + aqua('72% context left'),
  ],
  tests: [
    aqua('❯ ') + 'npm test -- search',
    '',
    purple(' RUN ') + '  Atlas ' + muted(' /  search'),
    '',
    check + ' routes.test.ts ' + muted('(12 tests)'),
    check + ' history.test.ts ' + muted('(8 tests)'),
    check + ' suggestions.test.ts ' + muted('(16 tests)'),
    check + ' shortcuts.test.ts ' + muted('(6 tests)'),
    '',
    ' Test Files  ' + green('4 passed') + muted('  (4)'),
    '      Tests  ' + green('42 passed') + muted(' (42)'),
    '   Duration  ' + '628ms',
    '',
    green(' PASS ') + muted(' Watching for file changes'),
  ],
  service: [
    aqua('❯ ') + 'npm run dev',
    '',
    aqua('  ATLAS API ') + muted(' /  local development'),
    '  Listening on ' + blue('http://localhost:4100'),
    '',
    '  ' + muted('GET') + '  /routes?from=portland    ' + green('200') + '  18ms',
    '  ' + muted('GET') + '  /routes?from=seattle     ' + green('200') + '  23ms',
    '  ' + muted('GET') + '  /tiles/12/655/1582       ' + green('200') + '   9ms',
    '',
    muted('  Latency · last 60s'),
    aqua('  ▁▂▃▃▅▂▂▃▃▄▆▇▅▃▃▂▄▃▂▃▃▄▅▃▂▂▃▁▂▃▃▂') ,
    '  p50 ' + green('14ms') + '     p95 ' + gold('31ms') + '     errors ' + green('0'),
  ],
};
const draw = () => process.stdout.write('\x1b[?25l\x1b[2J\x1b[H\r\n' +
  (scenes[scene] ?? [title]).map(line => '  ' + line).join('\r\n'));
process.stdout.write('\x1b]2;' + title + '\x07');
if (app) process.stdout.write('\x1b]7501;state=' + state + ':app=' + app + '\x07');
process.stdout.on('resize', draw);
draw();
process.stdin.resume();
