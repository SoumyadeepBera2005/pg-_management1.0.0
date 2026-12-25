import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import roomRoutes from './routes/rooms.js';
import memberRoutes from './routes/members.js';
import billRoutes from './routes/bills.js';
import choreRoutes from './routes/chores.js';
import mealRoutes from './routes/meals.js';
import ruleRoutes from './routes/rules.js';
import notificationRoutes from './routes/notifications.js';
import pushRoutes from './routes/push.js';
import chatRoutes from './routes/chat.js';
import reportRoutes from './routes/reports.js';
import noteRoutes from './routes/notes.js';

const app = express();

const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'upkeep-backend' });
});

app.use('/api/auth', authRoutes);
app.use('/api', roomRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/bills', billRoutes);
app.use('/api/chores', choreRoutes);
app.use('/api/meals', mealRoutes);
app.use('/api/rules', ruleRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/notes', noteRoutes);

app.use((err, _req, res, _next) => {
  const transientDatabaseError = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT'].includes(err.code);
  if (transientDatabaseError) {
    console.warn(`Temporary database connection failure (${err.code}); request can be retried.`);
    return res.status(503).json({ error: 'Database connection is temporarily unavailable. Please retry.' });
  }
  console.error(err);
  return res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

export default app;
