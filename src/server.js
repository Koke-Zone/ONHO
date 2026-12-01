require('dotenv').config({ quiet: true });
const app = require('./app');
const scheduler = require('./lib/scheduler');
const { knex } = require('./db');

const port = Number(process.env.PORT || 3000);

if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 24 || /change-me/.test(process.env.SESSION_SECRET))) {
  console.error('Refusing to start: set SESSION_SECRET in .env to a long random string (32+ characters) before going live.');
  process.exit(1);
}

(async () => {
  if (process.env.AUTO_MIGRATE !== 'false') await knex.migrate.latest();
  app.listen(port, () => {
    console.log(`1HomeOffice running on http://localhost:${port}`);
    if (!process.env.STRIPE_SECRET_KEY) console.log('  · Payments: DEMO mode (set STRIPE_SECRET_KEY for live Stripe)');
    if (!process.env.SMTP_HOST) console.log('  · Email: simulated (set SMTP_HOST to send)');
    if (!process.env.TWILIO_ACCOUNT_SID) console.log('  · SMS: simulated (set TWILIO_* to send)');
  });
  if (process.env.DISABLE_SCHEDULER !== 'true') scheduler.start();
})();
