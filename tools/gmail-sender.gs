// HQ Live: sends emails from your own Gmail: the website's "free page check" emails, and the emails you approve in Leads > Find clients.
// Set up once:
// 1. Go to script.google.com > New project, delete what's there and paste this file.
// 2. Change KEY below to a long password only you know (letters and numbers, no spaces).
// 3. Deploy > New deployment > type "Web app". Execute as: Me. Who has access: Anyone. Deploy, then allow access.
// 4. Copy the Web app URL (ends in /exec).
// 5. In Cloudflare > Workers & Pages > hqlive > Settings > Variables and Secrets, add two secrets:
//    GMAIL_SCRIPT_URL = that URL and GMAIL_SCRIPT_KEY = the same password as KEY.
const KEY = 'CHANGE-THIS-TO-YOUR-OWN-PASSWORD';

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (KEY.indexOf('CHANGE-THIS') === 0 || d.key !== KEY) return out({ ok: false, error: 'wrong key' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.to || '')) return out({ ok: false, error: 'bad address' });
    const opts = { htmlBody: d.html, name: 'HQ Live' };
    if (d.replyTo) opts.replyTo = d.replyTo;
    GmailApp.sendEmail(d.to, String(d.subject).slice(0, 200), d.text || '', opts);
    return out({ ok: true, left: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) });
  }
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
