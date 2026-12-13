// Mock handlers: asli payment/inventory/email integration ki jagah simulate karte hain.
// Failure simulate karne ke liye node.config me ye options de sakte ho:
//   failRate: 0..1          -> har attempt pe is probability se fail
//   failFirstAttempts: N    -> pehli N attempts pakka fail, uske baad success
// Default failRate env MOCK_FAIL_RATE se aata hai (0.3).

const { sleep } = require('./retry');

const delay = () => sleep(Number(process.env.MOCK_DELAY_MS ?? 800));

function simulateFailure(node, attempt) {
  const cfg = node.config || {};

  if (Number.isInteger(cfg.failFirstAttempts) && attempt <= cfg.failFirstAttempts) {
    throw new Error(`${node.type} failed (simulated, attempt ${attempt})`);
  }

  const rate = typeof cfg.failRate === 'number' ? cfg.failRate : Number(process.env.MOCK_FAIL_RATE ?? 0.3);
  if (Math.random() < rate) {
    throw new Error(`${node.type} failed (simulated random failure)`);
  }
}

const uid = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// handler(node, ctx, attempt) -> result object (ye result compensation ko wapas milta hai)
const handlers = {
  start: async () => ({}),

  payment: async (node, ctx, attempt) => {
    await delay();
    simulateFailure(node, attempt);
    return { paymentId: uid('pay'), amount: ctx.input.amount ?? 100, currency: ctx.input.currency || 'INR' };
  },

  inventory: async (node, ctx, attempt) => {
    await delay();
    simulateFailure(node, attempt);
    return { reservationId: uid('inv'), items: ctx.input.items || ['demo-item'] };
  },

  email: async (node, ctx, attempt) => {
    await delay();
    simulateFailure(node, attempt);
    return { messageId: uid('msg'), to: ctx.input.email || 'customer@example.com' };
  },

  end: async () => ({}),
};

function getHandler(type) {
  const handler = handlers[type];
  if (!handler) throw new Error(`No handler for node type "${type}"`);
  return handler;
}

module.exports = { handlers, getHandler };