// Socket.IO live tracking.
// Client: io(URL, { auth: { token } })
// Event:  "execution:update"  -> { executionId, workflowId, workflowName, status, currentNodeId, steps, ... }
// Har company ka alag room hai, isliye ek company ko doosri company ke events nahi milte.

const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Execution = require('../models/Execution');
const { events, toPayload } = require('../engine/stateMachine');

const EVENT = 'execution:update';

function initSockets(httpServer) {
  const origins = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const io = new Server(httpServer, { cors: { origin: origins, credentials: true } });

  // ---- Auth ----
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) return next(new Error('Unauthorized'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).lean();
      if (!user) return next(new Error('Unauthorized'));
      socket.data.tenantId = String(user.tenantId);
      socket.data.role = user.role;
      next();
    } catch (err) {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`tenant:${socket.data.tenantId}`);
    if (socket.data.role === 'superadmin') socket.join('superadmin');
  });

  const broadcast = (payload) => {
    io.to(`tenant:${payload.tenantId}`).to('superadmin').emit(EVENT, payload);
  };

  // ---- Source 1: engine events (default, local MongoDB pe bhi chalta hai) ----
  let usingEmitter = false;
  const useEmitter = () => {
    if (usingEmitter) return;
    usingEmitter = true;
    events.on(EVENT, broadcast);
    console.log('[socket] Live updates: engine events');
  };

  // ---- Source 2: MongoDB Change Streams (replica set / Atlas chahiye) ----
  if (process.env.USE_CHANGE_STREAMS === 'true') {
    try {
      const stream = Execution.watch([], { fullDocument: 'updateLookup' });
      stream.on('change', (change) => {
        if (change.fullDocument) broadcast(toPayload(change.fullDocument));
      });
      stream.on('error', (err) => {
        console.error('[socket] Change stream error, falling back to engine events:', err.message);
        stream.close().catch(() => {});
        useEmitter();
      });
      console.log('[socket] Live updates: MongoDB Change Streams');
    } catch (err) {
      console.error('[socket] Change streams unavailable, falling back:', err.message);
      useEmitter();
    }
  } else {
    useEmitter();
  }

  return io;
}

module.exports = initSockets;