import { maskDeep, maskText } from './mask';
import { OpsRecorder } from './ops-recorder';

const line = (over: Record<string, unknown>): string =>
  JSON.stringify({ level: 'error', time: 1, pid: 1, context: 'AdvanceService', msg: 'advance failed', ...over });

describe('maskText', () => {
  it.each([
    ['Failed to text +18483458488', 'Failed to text +•••8488'],
    ['call (848) 345-8488 now', 'call •••8488 now'],
    ['call 8483458488', 'call •••8488'],
    ['no user pat.smith+1@example.co.uk', 'no user p•••@example.co.uk'],
  ])('%s', (input, expected) => expect(maskText(input)).toBe(expected));

  it('leaves ids and times readable', () => {
    const text = 'conversation 3f2a1b4c-1234-4567-8901-123456789012 at 2026-12-26T17:17:42.123Z';
    expect(maskText(text)).toBe(text);
  });

  it('hides secrets and contact fields by name', () => {
    expect(maskDeep({ detail: { access_token: 'abc', Body: 'my address is 5 Elm', code: 7 } })).toEqual({
      detail: { access_token: '[REDACTED]', Body: '[REDACTED]', code: 7 },
    });
  });
});

describe('OpsRecorder', () => {
  it('turns repeats of one error into one issue, whoever it happened to', () => {
    const r = new OpsRecorder();
    r.logLine(line({ err: 'Failed to send SMS to 8488', conversationId: 'c1' }));
    r.logLine(line({ err: 'Failed to send SMS to 1234', conversationId: 'c2' }));
    r.logLine(line({ err: 'OpenAI timed out', conversationId: 'c2' }));
    const { issues } = r.drain();
    expect(issues.map((i) => [i.title, i.count])).toEqual([
      ['advance failed: Failed to send SMS to 1234', 2],
      ['advance failed: OpenAI timed out', 1],
    ]);
  });

  it('keeps the log lines that led up to it, without query strings or other conversations', () => {
    const r = new OpsRecorder();
    r.logLine(line({ level: 'info', msg: 'text received', conversationId: 'c1', req: { id: 1, method: 'GET', url: '/a?code=secret' } }));
    r.logLine(line({ level: 'info', msg: 'someone else', conversationId: 'c9' }));
    r.logLine(line({ conversationId: 'c1' }));
    const lines = r.drain().issues[0]!.sample.lines as Array<Record<string, unknown>>;
    expect(lines.map((l) => l.msg)).toEqual(['text received', 'advance failed']);
    expect(lines[0]!.request).toBe('GET /a');
    expect(JSON.stringify(lines)).not.toContain('secret');
  });

  it('keeps unexplained failures on different routes apart', () => {
    const r = new OpsRecorder();
    for (const url of ['/a?x=1', '/a?x=2', '/b']) {
      r.logLine(line({ msg: 'unexpected', err: { message: '' }, req: { id: url, method: 'GET', url } }));
    }
    expect(r.drain().issues.map((i) => [i.title, i.count])).toEqual([
      ['unexpected: GET /a', 2],
      ['unexpected: GET /b', 1],
    ]);
  });

  it("ignores warnings and pino-http's repeat of a failed request", () => {
    const r = new OpsRecorder();
    r.logLine(line({ level: 'warn' }));
    r.logLine(line({ responseTime: 12 }));
    r.logLine('not json');
    expect(r.drain().issues).toEqual([]);
  });

  it('loses nothing when a write fails', () => {
    const r = new OpsRecorder();
    r.count('ai', 'ok');
    r.logLine(line({}));
    const failed = r.drain();
    r.count('ai', 'ok');
    r.logLine(line({}));
    r.restore(failed);
    const batch = r.drain();
    expect(batch.metrics.reduce((n, m) => n + m.count, 0)).toBe(2);
    expect(batch.issues[0]!.count).toBe(2);
  });
});
