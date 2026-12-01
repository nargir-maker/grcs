import nodemailer from 'nodemailer';

let transporter: nodemailer.Transporter | null = null;

function getTransporter(): nodemailer.Transporter | null {
  if (transporter) return transporter;
  if (!process.env.GMAIL_SMTP_USER || !process.env.GMAIL_SMTP_APP_PASSWORD) return null;
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_SMTP_USER,
      pass: process.env.GMAIL_SMTP_APP_PASSWORD,
    },
  });
  return transporter;
}

export async function sendMail(opts: { to: string; subject: string; html: string; text?: string }): Promise<boolean> {
  const t = getTransporter();
  if (!t) {
    console.error('Mailer not configured — GMAIL_SMTP_USER/GMAIL_SMTP_APP_PASSWORD missing.');
    return false;
  }
  try {
    await t.sendMail({
      from: `"GRC Platform" <${process.env.GMAIL_SMTP_USER}>`,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
    });
    return true;
  } catch (e) {
    console.error('sendMail error:', e);
    return false;
  }
}

export function buildApprovalResultEmail(approved: boolean, locale: string, reason?: string) {
  const isEl = locale !== 'en';
  if (approved) {
    const subject = isEl ? 'Η αίτηση διοργανωτή εγκρίθηκε' : 'Your organizer application was approved';
    const html = isEl
      ? `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
          <h2>Εγκρίθηκε!</h2>
          <p>Η αίτησή σου ως διοργανωτή εγκρίθηκε. Μπορείς τώρα να συνδεθείς με το email και τον κωδικό πρόσβασης που δήλωσες.</p>
         </div>`
      : `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
          <h2>Approved!</h2>
          <p>Your organizer application has been approved. You can now log in with the email and password you registered.</p>
         </div>`;
    return { subject, html };
  }
  const subject = isEl ? 'Η αίτηση διοργανωτή απορρίφθηκε' : 'Your organizer application was rejected';
  const reasonHtml = reason
    ? (isEl ? `<p><b>Λόγος:</b> ${reason}</p>` : `<p><b>Reason:</b> ${reason}</p>`)
    : '';
  const html = isEl
    ? `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
        <h2>Απορρίφθηκε</h2>
        <p>Δυστυχώς η αίτησή σου ως διοργανωτή απορρίφθηκε.</p>
        ${reasonHtml}
       </div>`
    : `<div style="font-family:sans-serif;max-width:480px;margin:0 auto">
        <h2>Rejected</h2>
        <p>Unfortunately your organizer application was rejected.</p>
        ${reasonHtml}
       </div>`;
  return { subject, html };
}
