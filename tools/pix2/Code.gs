// Pixel Animator cloud saves.
// Paste this into a script attached to your NEW "Pixel Projects" spreadsheet
// (open that sheet > Extensions > Apps Script).

// The ID of your existing roster spreadsheet (the long string in its URL,
// between /d/ and /edit). Column A = name, column B = password, first sheet.
const ROSTER_ID = 'PASTE_ROSTER_SPREADSHEET_ID_HERE';

// Teacher password for read-only access to every student's projects.
// Change this! (Until you do, teacher mode stays switched off.)
const TEACHER_PASSWORD = 'CHANGE_ME';

const CHUNK = 45000; // a cell holds ~50,000 characters, so big projects span several cells

function doPost(e) {
  let out;
  try {
    out = handle(JSON.parse(e.postData.contents));
  } catch (err) {
    out = { ok: false, error: 'Something went wrong. Please try again.' };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function handle(req) {
  if (req.action === 'teacherList' || req.action === 'teacherLoad') return handleTeacher(req);

  const student = checkLogin(req.name, req.password);
  if (!student) return { ok: false, error: "That name and password didn't match." };

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = getStudentSheet(student);

    if (req.action === 'save') {
      const pname = String(req.projectName || '').trim().substring(0, 60) || 'Untitled';
      const data = String(req.data || '');
      if (data.length > 400000) return { ok: false, error: 'This project is too big to save.' };

      const chunks = [];
      for (let i = 0; i < data.length; i += CHUNK) chunks.push(data.substr(i, CHUNK));
      const row = [pname, new Date().toISOString()].concat(chunks);

      let r = findRow(sh, pname);
      if (r < 0) r = Math.max(sh.getLastRow(), 1) + 1;
      if (sh.getMaxColumns() < row.length) {
        sh.insertColumnsAfter(sh.getMaxColumns(), row.length - sh.getMaxColumns());
      }
      sh.getRange(r, 1, 1, sh.getMaxColumns()).clearContent();
      const target = sh.getRange(r, 1, 1, row.length);
      target.setNumberFormat('@'); // keep everything as plain text
      target.setValues([row]);
    }

    if (req.action === 'load') {
      const r = findRow(sh, String(req.projectName || ''));
      if (r < 0) return { ok: false, error: 'Project not found.' };
      const cells = sh.getRange(r, 3, 1, sh.getMaxColumns() - 2).getValues()[0];
      return { ok: true, name: student, data: cells.join('') };
    }

    return { ok: true, name: student, projects: listProjects(sh) };
  } finally {
    lock.releaseLock();
  }
}

// Read-only: lists every student's projects, or loads one.
function handleTeacher(req) {
  if (TEACHER_PASSWORD === 'CHANGE_ME' || req.teacherPassword !== TEACHER_PASSWORD) {
    return { ok: false, error: "That teacher password didn't match." };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (req.action === 'teacherLoad') {
    const sh = ss.getSheetByName(String(req.student || ''));
    if (!sh) return { ok: false, error: 'Student not found.' };
    const r = findRow(sh, String(req.projectName || ''));
    if (r < 0) return { ok: false, error: 'Project not found.' };
    const cells = sh.getRange(r, 3, 1, sh.getMaxColumns() - 2).getValues()[0];
    return { ok: true, data: cells.join('') };
  }

  const projects = [];
  ss.getSheets().forEach(sh => {
    listProjects(sh).forEach(p => projects.push({ student: sh.getName(), name: p.name, saved: p.saved }));
  });
  return { ok: true, projects: projects };
}

function checkLogin(name, password) {
  if (!name || !password) return null;
  const rows = SpreadsheetApp.openById(ROSTER_ID).getSheets()[0].getDataRange().getValues();
  const n = String(name).trim().toLowerCase();
  const p = String(password).trim();
  for (const r of rows) {
    if (String(r[0]).trim().toLowerCase() === n && String(r[1]).trim() === p) {
      return String(r[0]).trim();
    }
  }
  return null;
}

function getStudentSheet(student) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tab = student.replace(/[\[\]*?:\/\\]/g, '_').substring(0, 90);
  let sh = ss.getSheetByName(tab);
  if (!sh) {
    sh = ss.insertSheet(tab);
    sh.appendRow(['project name', 'last saved', 'data (split across columns)']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function findRow(sh, pname) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const names = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < names.length; i++) {
    if (String(names[i][0]) === pname) return i + 2;
  }
  return -1;
}

function listProjects(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 2).getValues()
    .filter(r => r[0] !== '')
    .map(r => ({ name: String(r[0]), saved: String(r[1]) }))
    .sort((a, b) => (a.saved < b.saved ? 1 : -1));
}
