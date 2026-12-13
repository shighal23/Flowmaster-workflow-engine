// Compensation = pehle se successful step ko "undo" karna.
// Email wapas nahi hoti, isliye uska compensation nahi hai.

const { withRetry, sleep } = require('./retry');

const delay = () => sleep(Number(process.env.MOCK_DELAY_MS ?? 800));

// compensation(node, stepResult, ctx)
const compensations = {
  payment: async (node, result) => {
    await delay();
    console.log(`[saga] Refund payment ${result.paymentId}`);
    return { refunded: true, paymentId: result.paymentId };
  },

  inventory: async (node, result) => {
    await delay();
    console.log(`[saga] Release inventory ${result.reservationId}`);
    return { released: true, reservationId: result.reservationId };
  },
};

const hasCompensation = (type) => typeof compensations[type] === 'function';

// Compensation khud bhi fail ho sakti hai, isliye 3 baar retry
async function compensateStep(node, result, ctx) {
  if (!hasCompensation(node.type)) return { skipped: true };
  const out = await withRetry(() => compensations[node.type](node, result || {}, ctx), { maxAttempts: 3 });
  return { skipped: false, ...out };
}

module.exports = { compensations, hasCompensation, compensateStep };