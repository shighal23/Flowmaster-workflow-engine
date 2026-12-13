// Demo data: 2 tenants, 4 users, 3 workflows.
// Run: npm run seed     (purana data DELETE ho jaata hai)

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Workflow = require('../models/Workflow');
const Execution = require('../models/Execution');
const { validateWorkflow } = require('../services/validation');

const PASSWORD = process.env.SEED_PASSWORD || 'Test@123';

const LABELS = { start: 'Start', payment: 'Payment', inventory: 'Inventory', email: 'Send Email', end: 'End' };

// steps = [['start'], ['payment', { config }], ..., ['end']]
function buildChain(steps) {
  const nodes = steps.map(([type, config], i) => ({
    id: `n${i + 1}`,
    type,
    label: LABELS[type],
    position: { x: i * 220, y: 120 },
    config: config || {},
  }));
  const edges = nodes.slice(1).map((n, i) => ({ id: `e${i + 1}`, source: nodes[i].id, target: n.id }));
  return { nodes, edges };
}

async function seed() {
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
    console.error('Refusing to wipe a production database. Use --force if you really mean it.');
    process.exit(1);
  }

  await connectDB();
  await Promise.all([Execution.deleteMany({}), Workflow.deleteMany({}), User.deleteMany({}), Tenant.deleteMany({})]);

  const [acme, globex] = await Tenant.create([{ name: 'Acme Corp' }, { name: 'Globex Inc' }]);

  // User.create (insertMany nahi) taaki password hash ho
  const users = [];
  for (const u of [
    { name: 'Alice (Platform Admin)', email: 'alice@acme.com', role: 'superadmin', tenantId: acme._id },
    { name: 'Bob', email: 'bob@acme.com', role: 'user', tenantId: acme._id },
    { name: 'Carol (Admin)', email: 'carol@globex.com', role: 'admin', tenantId: globex._id },
    { name: 'Dave', email: 'dave@globex.com', role: 'user', tenantId: globex._id },
  ]) {
    users.push(await User.create({ ...u, password: PASSWORD }));
  }

  const definitions = [
    {
      tenantId: acme._id,
      createdBy: users[0]._id,
      name: 'Order Processing',
      description: 'Payment, inventory reserve, then confirmation email (kabhi kabhi retry hoga)',
      ...buildChain([
        ['start'],
        ['payment', { maxAttempts: 3, failRate: 0.2 }],
        ['inventory', { maxAttempts: 3, failRate: 0.2 }],
        ['email', { maxAttempts: 3, failRate: 0.2 }],
        ['end'],
      ]),
    },
    {
      tenantId: acme._id,
      createdBy: users[0]._id,
      name: 'Quick Payment',
      description: 'Sirf payment, hamesha success',
      ...buildChain([['start'], ['payment', { maxAttempts: 3, failRate: 0 }], ['end']]),
    },
    {
      tenantId: globex._id,
      createdBy: users[2]._id,
      name: 'Compensation Demo',
      description: 'Email hamesha fail hota hai -> inventory release + payment refund dikhega',
      ...buildChain([
        ['start'],
        ['payment', { maxAttempts: 3, failRate: 0 }],
        ['inventory', { maxAttempts: 3, failRate: 0 }],
        ['email', { maxAttempts: 3, failRate: 1 }],
        ['end'],
      ]),
    },
  ];

  for (const def of definitions) {
    const check = validateWorkflow(def);
    if (!check.valid) throw new Error(`Seed workflow "${def.name}" is invalid: ${JSON.stringify(check.errors)}`);
    await Workflow.create({ ...def, status: 'published', version: 1, publishedAt: new Date() });
  }

  console.log('\nSeed complete: 2 tenants, 4 users, 3 workflows (published)\n');
  console.log(`Password for all users: ${PASSWORD}`);
  console.log('  alice@acme.com    superadmin (Acme Corp)  - sab companies dekh sakta hai');
  console.log('  bob@acme.com      user       (Acme Corp)');
  console.log('  carol@globex.com  admin      (Globex Inc)');
  console.log('  dave@globex.com   user       (Globex Inc)\n');

  await mongoose.connection.close();
}

seed().catch(async (err) => {
  console.error('Seed failed:', err);
  await mongoose.connection.close().catch(() => {});
  process.exit(1);
});