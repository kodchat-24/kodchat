const nodemailer = require('nodemailer');

console.log('GMAIL_USER =', process.env.GMAIL_USER);
console.log('Parol uzunligi =', (process.env.GMAIL_APP_PASSWORD || '').length);

const t = nodemailer.createTransport({
  service: 'gmail',
  auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
});

t.verify()
  .then(() => console.log('OK: Gmail ulandi'))
  .catch((e) => console.log('XATO:', e.message));
