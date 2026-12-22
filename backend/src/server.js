import 'dotenv/config';
import app from './app.js';
import { initDatabase } from './db/init.js';
import { startTaskReminderScheduler } from './utils/taskReminders.js';

const PORT = Number(process.env.PORT || 5000);

try {
  await initDatabase();
} catch (error) {
  console.error('Failed to initialize database before starting the API:', error);
  process.exit(1);
}

app.listen(PORT, () => {
  console.log(`UpKeep backend listening on http://localhost:${PORT}`);
  startTaskReminderScheduler();
});
