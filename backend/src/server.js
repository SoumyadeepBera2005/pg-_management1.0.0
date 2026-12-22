import 'dotenv/config';
import app from './app.js';
import { startTaskReminderScheduler } from './utils/taskReminders.js';

const PORT = Number(process.env.PORT || 5000);

app.listen(PORT, () => {
  console.log(`UpKeep backend listening on http://localhost:${PORT}`);
  startTaskReminderScheduler();
});
