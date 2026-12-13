const request = require('supertest');
const helpers = require('./helpers');
const { app } = require('../server');
const User = require('../models/User');
const jwt = require('jsonwebtoken');

beforeAll(helpers.connect);
afterEach(helpers.clear);
afterAll(helpers.close);

const authed = (token) => ({ Authorization: `Bearer ${token}` });

describe('tenant isolation', () => {
  test('a tenant cannot read, update, delete or run another tenant\'s workflow', async () => {
    const a = await helpers.signup(request, app);
    const b = await helpers.signup(request, app);

    const created = await request(app).post('/api/workflows').set(authed(a.token)).send(helpers.simpleWorkflow());
    expect(created.status).toBe(201);
    const id = created.body.data._id;

    expect((await request(app).get(`/api/workflows/${id}`).set(authed(b.token))).status).toBe(404);
    expect((await request(app).put(`/api/workflows/${id}`).set(authed(b.token)).send({ name: 'hacked' })).status).toBe(404);
    expect((await request(app).delete(`/api/workflows/${id}`).set(authed(b.token))).status).toBe(404);
    expect((await request(app).post(`/api/workflows/${id}/run`).set(authed(b.token))).status).toBe(404);

    const list = await request(app).get('/api/workflows').set(authed(b.token));
    expect(list.body.data).toHaveLength(0);

    // Owner ko sab kuch milta hai
    expect((await request(app).get(`/api/workflows/${id}`).set(authed(a.token))).status).toBe(200);
  });

  test('tenantId in the request body is ignored', async () => {
    const a = await helpers.signup(request, app);
    const b = await helpers.signup(request, app);

    const created = await request(app)
      .post('/api/workflows')
      .set(authed(a.token))
      .send({ ...helpers.simpleWorkflow(), tenantId: b.user.tenantId });

    expect(String(created.body.data.tenantId)).toBe(String(a.user.tenantId));
    const list = await request(app).get('/api/workflows').set(authed(b.token));
    expect(list.body.data).toHaveLength(0);
  });
});

describe('workflow lifecycle', () => {
  test('validate -> publish -> run', async () => {
    const a = await helpers.signup(request, app);
    const created = await request(app).post('/api/workflows').set(authed(a.token)).send(helpers.simpleWorkflow());
    const id = created.body.data._id;

    // draft run nahi ho sakta
    expect((await request(app).post(`/api/workflows/${id}/run`).set(authed(a.token))).status).toBe(400);

    const validate = await request(app).post(`/api/workflows/${id}/validate`).set(authed(a.token));
    expect(validate.body.data.valid).toBe(true);

    const published = await request(app).post(`/api/workflows/${id}/publish`).set(authed(a.token));
    expect(published.status).toBe(200);
    expect(published.body.data.status).toBe('published');
    expect(published.body.data.version).toBe(1);

    const run = await request(app).post(`/api/workflows/${id}/run`).set(authed(a.token)).send({ amount: 500 });
    expect(run.status).toBe(202);
    expect(run.body.data.status).toBe('PENDING');
  });

  test('invalid workflow cannot be published, editing resets to draft', async () => {
    const a = await helpers.signup(request, app);
    const bad = await request(app)
      .post('/api/workflows')
      .set(authed(a.token))
      .send({ name: 'Broken', nodes: [{ id: '1', type: 'payment' }], edges: [] });
    const publish = await request(app).post(`/api/workflows/${bad.body.data._id}/publish`).set(authed(a.token));
    expect(publish.status).toBe(400);
    expect(publish.body.errors.length).toBeGreaterThan(0);

    const good = await request(app).post('/api/workflows').set(authed(a.token)).send(helpers.simpleWorkflow());
    const id = good.body.data._id;
    await request(app).post(`/api/workflows/${id}/publish`).set(authed(a.token));
    const edited = await request(app).put(`/api/workflows/${id}`).set(authed(a.token)).send({ name: 'Renamed' });
    expect(edited.body.data.status).toBe('draft');
  });
});

describe('roles', () => {
  test('normal user cannot open admin APIs, admin can', async () => {
    const admin = await helpers.signup(request, app);
    const member = await User.create({
      name: 'Member',
      email: 'member@example.com',
      password: 'Test@1234',
      role: 'user',
      tenantId: admin.user.tenantId,
    });
    const memberToken = jwt.sign({ id: member._id }, process.env.JWT_SECRET);

    expect((await request(app).get('/api/admin/users').set(authed(memberToken))).status).toBe(403);

    const res = await request(app).get('/api/admin/users').set(authed(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
  });

  test('admin only sees users and tenants of their own company', async () => {
    const a = await helpers.signup(request, app);
    await helpers.signup(request, app); // doosri company

    const users = await request(app).get('/api/admin/users').set(authed(a.token));
    expect(users.body.data).toHaveLength(1);

    const tenants = await request(app).get('/api/admin/tenants').set(authed(a.token));
    expect(tenants.body.data).toHaveLength(1);
  });
});