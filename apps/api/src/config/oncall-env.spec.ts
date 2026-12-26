import { loadEnv } from './env';

const base = { NODE_ENV: 'test', APP_URL: 'https://a.test', API_URL: 'https://b.test' };

describe('on-call env', () => {
  it('is optional', () => {
    expect(loadEnv(base)).toMatchObject({ ONCALL_EMAILS: [], ONCALL_PHONES: [] });
  });

  it('reads lists', () => {
    const env = loadEnv({ ...base, ONCALL_PHONES: '+17325550100, +17325550101', ONCALL_SMS_FROM: '+17325550199' });
    expect(env.ONCALL_PHONES).toEqual(['+17325550100', '+17325550101']);
  });

  it('refuses settings that could never deliver an alert', () => {
    expect(() => loadEnv({ ...base, ONCALL_PHONES: '+17325550100' })).toThrow('ONCALL_SMS_FROM');
    expect(() => loadEnv({ ...base, ONCALL_PHONES: '732-555-0100', ONCALL_SMS_FROM: '+17325550199' })).toThrow('ONCALL_PHONES');
    expect(() => loadEnv({ ...base, ONCALL_EMAILS: 'vikas' })).toThrow('ONCALL_EMAILS');
  });
});
