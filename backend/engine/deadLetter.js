// Dead-letter queue: jo executions retries ke baad bhi fail hui unko yahan mark karte hain.
// Admin panel isi se failed executions dikhata hai.

const Execution = require('../models/Execution');

// Sirf fields set karta hai; save state machine ka transition karta hai.
function markDeadLetter(exec, reason) {
  exec.inDeadLetter = true;
  exec.deadLetterReason = reason;
  exec.deadLetteredAt = new Date();
  return exec;
}

async function listDeadLetters(filter = {}, { skip = 0, limit = 20 } = {}) {
  const query = { ...filter, $or: [{ inDeadLetter: true }, { status: 'FAILED' }] };
  const [items, total] = await Promise.all([
    Execution.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Execution.countDocuments(query),
  ]);
  return { items, total };
}

module.exports = { markDeadLetter, listDeadLetters };