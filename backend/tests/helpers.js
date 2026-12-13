// Test setup: in-memory MongoDB (pehli baar mongod binary download hoti hai)
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret';
process.env.JWT_EXPIRES_IN = '1d';
process.env.MOCK_DELAY_MS = '0';
process.env.RETRY_BASE_MS = '1';
process.env.MONGOMS_VERSION = '7.0.14';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;

exports.connect = async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
};

exports.clear = async () => {
  for (const collection of Object.values(mongoose.connection.collections)) {
    await collection.deleteMany({});
  }
};

exports.close = async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
};

// Signup helper: nayi company + admin, token wapas
exports.signup = async (request, app, overrides = {}) => {
  const n = Math.random().toString(36).slice(2, 8);
  const body = {
    name: 'Test User',
    email: `user_${n}@example.com`,
    password: 'Test@1234',
    companyName: `Company ${n}`,
    ...overrides,
  };
  const res = await request(app).post('/api/auth/signup').send(body);
  return { token: res.body.data.token, user: res.body.data.user, body };
};

// Chhota valid workflow body: Start -> Payment -> End
exports.simpleWorkflow = (name = 'Test Flow') => ({
  name,
  nodes: [
    { id: '1', type: 'start', position: { x: 0, y: 0 } },
    { id: '2', type: 'payment', position: { x: 200, y: 0 }, config: { maxAttempts: 3, failRate: 0 } },
    { id: '3', type: 'end', position: { x: 400, y: 0 } },
  ],
  edges: [
    { id: 'e1', source: '1', target: '2' },
    { id: 'e2', source: '2', target: '3' },
  ],
});