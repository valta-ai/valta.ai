// Google Apps Script that lets valta.ai/admin read the private "Business Digital Infrastructure"
// sheet. It runs as the Google account that deploys it (contact@valta.ai, the sheet's owner),
// so the sheet itself stays private. It only answers requests that carry the right token.
//
// Setup (once, signed in to Google as contact@valta.ai):
// 1. Go to https://script.google.com → New project. Paste this whole file over the sample code.
// 2. Project Settings (gear icon) → Script Properties → Add property:
//      TOKEN = a long random string (the same value goes into Cloudflare as SHEET_API_TOKEN).
// 3. Deploy → New deployment → type "Web app".
//      Execute as: Me (contact@valta.ai)
//      Who has access: Anyone
//    Click Deploy, approve the permissions, and copy the Web app URL (ends in /exec).
//    That URL goes into Cloudflare as SHEET_API_URL.
// After editing this script later, use Deploy → Manage deployments → Edit → New version,
// so the URL stays the same.

const SHEET_ID = "1jIC3Pi2ERZxePqBOwCmYCAj9hhFfIBgztsKOhn4kR74";
const ALLOWED_SHEETS = ["Valta.ai Agency Clients"];

function doGet(e) {
  const token = PropertiesService.getScriptProperties().getProperty("TOKEN");
  const p = (e && e.parameter) || {};
  if (!token || p.token !== token) return json({ error: "unauthorized" });

  const name = p.sheet || ALLOWED_SHEETS[0];
  if (ALLOWED_SHEETS.indexOf(name) === -1) return json({ error: "sheet not allowed" });

  const book = SpreadsheetApp.openById(SHEET_ID);
  const sheet = book.getSheetByName(name);
  if (!sheet) return json({ error: "sheet not found: " + name });

  return json({
    sheet: name,
    title: book.getName(),
    url: book.getUrl() + "#gid=" + sheet.getSheetId(),
    readAt: new Date().toISOString(),
    values: sheet.getDataRange().getDisplayValues(),
  });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
