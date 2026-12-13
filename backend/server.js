require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const mongoose = require('mongoose');

const connectDB = require('./config/db');
const errorHandler = require('./middleware/errorHandler');
const { apiLimiter } = require('./middleware/rateLimit');
const initSockets = require('./sockets');
const { recoverStuckExecutions } = require('./engine').default;

const app = express();

if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(helmet());
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Health check (rate limit se pehle)
app.get('/api/health', (req, res) =>
  res.json({ success: true, message: 'OK', db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' })
);

app.use('/api', apiLimiter);
app.use('/api/auth', require('./routes/auth'));
app.use('/api/workflows', require('./routes/workflows'));
app.use('/api/executions', require('./routes/executions'));
app.use('/api/admin', require('./routes/admin'));

app.use(errorHandler.notFound);
app.use(errorHandler); // hamesha sabse last me

async function start() {
  for (const key of ['MONGO_URI', 'JWT_SECRET']) {
    if (!process.env[key]) {
      console.error(`Missing ${key} in .env`);
      process.exit(1);
    }
  }

  await connectDB();

  const recovered = await recoverStuckExecutions();
  if (recovered) console.log(`Marked ${recovered} unfinished execution(s) as FAILED after restart`);

  const server = http.createServer(app); // Socket.IO isi http server pe chalta hai
  const io = initSockets(server);
  app.set('io', io);

  const PORT = process.env.PORT || 5000;
  server.listen(PORT, () => console.log(`Server running on port ${PORT}`));

  const shutdown = () => {
    console.log('Shutting down...');
    io.close();
    server.close(() => mongoose.connection.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = { app, start };