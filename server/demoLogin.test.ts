import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { env } from './config';
import { db } from './db';
import { resetDemoLogin, showLoginCode } from './session';
import { buildWorld, resetDb } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const DEMO = '9000000001'; // clinic A's owner in the test world
const post = (path: string, body: object) => request(app).post(path).set('Origin', ORIGIN).send(body);

describe('demo login (DEMO_LOGIN_PHONE + DEMO_LOGIN_CODE)', () => {
  beforeEach(async () => {
    await resetDb();
    await buildWorld({ shared: true });
    resetDemoLogin();
    Object.assign(env, { DEMO_LOGIN_PHONE: DEMO, DEMO_LOGIN_CODE: '246810' });
  });
  afterEach(() => Object.assign(env, { DEMO_LOGIN_PHONE: undefined, DEMO_LOGIN_CODE: undefined }));

  it('logs the demo phone in with the fixed code, and sends no code', async () => {
    await post('/api/auth/otp/request', { phone: DEMO }).expect(200);
    expect(await db.otpCode.count()).toBe(0);
    expect(await db.message.count({ where: { class: 'otp' } })).toBe(0);
    const r = await post('/api/auth/otp/verify', { phone: DEMO, code: '246810' }).expect(200);
    expect(r.body.role).toBe('OWNER');
  });

  it('refuses a wrong code, and stops after 10 wrong tries even for the right one', async () => {
    await post('/api/auth/otp/verify', { phone: DEMO, code: '111111' }).expect(401);
    for (let i = 0; i < 9; i++) await post('/api/auth/otp/verify', { phone: DEMO, code: '111111' }).expect(401);
    await post('/api/auth/otp/verify', { phone: DEMO, code: '246810' }).expect(401);
  });

  it('changes nothing for any other phone: the fixed code does not work there', async () => {
    await post('/api/auth/otp/request', { phone: '9000000002' }).expect(200);
    expect(await db.otpCode.count()).toBe(1);
    await post('/api/auth/otp/verify', { phone: '9000000002', code: '246810' }).expect(401);
  });

  it('shows the code in production only with SHOW_LOGIN_CODE=true', async () => {
    expect(showLoginCode(true)).toBe(false);
    Object.assign(env, { SHOW_LOGIN_CODE: 'true' });
    try {
      expect(showLoginCode(true)).toBe(true);
      const demo = await post('/api/auth/otp/request', { phone: DEMO }).expect(200);
      expect(demo.body.code).toBe('246810');
      const other = await post('/api/auth/otp/request', { phone: '9000000002' }).expect(200);
      await post('/api/auth/otp/verify', { phone: '9000000002', code: other.body.code }).expect(200);
    } finally {
      Object.assign(env, { SHOW_LOGIN_CODE: 'false' });
    }
  });

  it('is off unless both settings are set', async () => {
    Object.assign(env, { DEMO_LOGIN_CODE: undefined });
    await post('/api/auth/otp/request', { phone: DEMO }).expect(200);
    expect(await db.otpCode.count()).toBe(1);
    await post('/api/auth/otp/verify', { phone: DEMO, code: '246810' }).expect(401);
  });
});
