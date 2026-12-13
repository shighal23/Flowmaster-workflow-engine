const request = require('supertest');
const helpers = require('./helpers');
const { app } = require('../server');

beforeAll(helpers.connect);
afterEach(helpers.clear);
afterAll(helpers.close);

describe('auth', () => {
  test('signup creates a company and returns a token', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Asha',
      email: 'asha@example.com',
      password: 'Test@1234',
      companyName: 'Asha Co',
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.role).toBe('admin');
    expect(res.body.data.user.password).toBeUndefined();
  });

  test('signup rejects short password and duplicate email', async () => {
    const short = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'A', email: 'a@example.com', password: '123', companyName: 'X' });
    expect(short.status).toBe(400);

    const body = { name: 'A', email: 'dup@example.com', password: 'Test@1234', companyName: 'X' };
    expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(201);
    expect((await request(app).post('/api/auth/signup').send(body)).status).toBe(409);
  });

  test('login works with the right password only', async () => {
    const { body } = await helpers.signup(request, app);

    const ok = await request(app).post('/api/auth/login').send({ email: body.email, password: body.password });
    expect(ok.status).toBe(200);
    expect(ok.body.data.token).toBeTruthy();

    const bad = await request(app).post('/api/auth/login').send({ email: body.email, password: 'wrong-password' });
    expect(bad.status).toBe(401);
    expect(bad.body.success).toBe(false);
  });

  test('protected routes need a valid token', async () => {
    expect((await request(app).get('/api/workflows')).status).toBe(401);
    const res = await request(app).get('/api/workflows').set('Authorization', 'Bearer not-a-real-token');
    expect(res.status).toBe(401);
  });

  test('/me returns the logged-in user', async () => {
    const { token, user } = await helpers.signup(request, app);
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(user.email);
  });
});