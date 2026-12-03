import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { AppVariables, Env } from './types';
import authRoutes from './routes/auth';
import profileRoutes from './routes/profile';
import resumeRoutes from './routes/resumes';
import adminRoutes from './routes/admin';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use('/api/*', cors());

app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.json({ error: err.message || 'Internal Server Error' }, 500);
});

app.get('/api/health', (c) => {
  return c.json({
    status: 'ok',
    service: c.env.APP_NAME || 'SmartCV Studio',
    serverless: true,
    timestamp: new Date().toISOString(),
  });
});

app.route('/api/auth', authRoutes);
app.route('/api/profile', profileRoutes);
app.route('/api/resumes', resumeRoutes);
app.route('/api/admin', adminRoutes);

// Serve static SPA assets for all non-API routes
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not found' }, 404);
});

export default app;
