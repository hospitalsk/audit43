require('dotenv').config();
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const AdmZip = require('adm-zip');
const mysql = require('mysql2/promise');
const path = require('path');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'audit43-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 }
}));

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'audit43_db',
  waitForConnections: true,
  connectionLimit: 10
});

// กฎตรวจสอบโครงสร้าง 43 แฟ้ม (v.2.4) แยกตามแผนกที่รับผิดชอบ
const FILE_RULES = {
  'PERSON.TXT': {
    dept: 'REG',
    cols: 36,
    refIdx: 1,
    guide: 'เข้าเมนู ทะเบียนผู้ป่วย (Patient Registry) ค้นหา PID/HN แล้วแก้ไขเลข 13 หลัก/วันเกิด/เพศ',
    checks: [
      { idx: 2, name: 'CID (เลข 13 หลัก)', required: true, len: 13 },
      { idx: 4, name: 'NAME (ชื่อ)', required: true },
      { idx: 5, name: 'LNAME (นามสกุล)', required: true },
      { idx: 7, name: 'SEX (เพศ)', required: true },
      { idx: 8, name: 'BIRTH (วันเกิด YYYYMMDD)', required: true, isDate: true }
    ]
  },
  'SERVICE.TXT': {
    dept: 'OPD',
    cols: 33,
    refIdx: 2,
    guide: 'เข้า One Stop Service เปิด VN นี้ ตรวจสอบสิทธิการรักษา เวลาซักประวัติ และอาการสำคัญ',
    checks: [
      { idx: 1, name: 'PID', required: true },
      { idx: 2, name: 'SEQ (VN)', required: true },
      { idx: 3, name: 'DATE_SERV (วันที่รับบริการ)', required: true, isDate: true },
      { idx: 15, name: 'INSTYPE (รหัสสิทธิ)', required: true }
    ]
  },
  'DIAGNOSIS_OPD.TXT': {
    dept: 'OPD',
    cols: 8,
    refIdx: 2,
    guide: 'เข้า One Stop Service เปิด VN นี้ ไปที่แท็บ วินิจฉัยโรค แก้ไขรหัส ICD-10 หรือ DiagType',
    checks: [
      { idx: 2, name: 'SEQ (VN)', required: true },
      { idx: 4, name: 'DIAGTYPE (ประเภทวินิจฉัย)', required: true },
      { idx: 5, name: 'DIAGCODE (รหัสโรค ICD-10)', required: true }
    ]
  },
  'DRUG_OPD.TXT': {
    dept: 'PHARM',
    cols: 15,
    refIdx: 2,
    guide: 'เข้าห้องจ่ายยา เปิด VN นี้ ตรวจสอบรหัสยา 24 หลัก (DIDSTD) และรวมรายการยาที่สั่งซ้ำ',
    checks: [
      { idx: 2, name: 'SEQ (VN)', required: true },
      { idx: 4, name: 'DIDSTD (รหัสยา 24 หลัก)', required: true, len: 24 },
      { idx: 6, name: 'AMOUNT (จำนวนจ่าย)', required: true }
    ]
  },
  'ADMISSION.TXT': {
    dept: 'IPD',
    cols: 23,
    refIdx: 2,
    guide: 'เข้าเมนู ระบบผู้ป่วยใน (IPD) ค้นหา AN ตรวจสอบวันรับไว้ วันจำหน่าย และสถานภาพการจำหน่าย',
    checks: [
      { idx: 2, name: 'AN', required: true },
      { idx: 3, name: 'DATETIME_ADMIT', required: true }
    ]
  }
};

function isValidDate8(val) {
  return /^\d{8}$/.test(val);
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบ' });
  next();
}

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const [rows] = await pool.query(
      'SELECT id, username, dept_code, dept_name FROM users WHERE username = ? AND password = ?',
      [username, password]
    );
    if (rows.length === 0) return res.status(401).json({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    req.session.user = rows[0];
    res.json({ user: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  res.json({ user: req.session.user || null });
});

app.post('/api/upload', requireAuth, upload.single('zipfile'), async (req, res) => {
  if (req.session.user.dept_code !== 'ALL') {
    return res.status(403).json({ error: 'เฉพาะศูนย์จัดเก็บข้อมูล (Admin) เท่านั้นที่อัปโหลดได้' });
  }
  if (!req.file) return res.status(400).json({ error: 'กรุณาเลือกไฟล์ .zip' });

  try {
    const zip = new AdmZip(req.file.buffer);
    const entries = zip.getEntries();
    const errorsFound = [];
    const serviceSeqSet = new Set();
    const fileMap = {};

    entries.forEach(entry => {
      if (!entry.isDirectory) {
        const upperName = path.basename(entry.entryName).toUpperCase();
        fileMap[upperName] = entry.getData().toString('utf8');
      }
    });

    if (fileMap['SERVICE.TXT']) {
      const lines = fileMap['SERVICE.TXT'].split(/\r?\n/).filter(Boolean);
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split('|');
        if (cols[2]) serviceSeqSet.add(cols[2].trim());
      }
    }

    for (const [fileName, rule] of Object.entries(FILE_RULES)) {
      if (!fileMap[fileName]) continue;
      const lines = fileMap[fileName].split(/\r?\n/).filter(Boolean);
      const dupCheckSet = new Set();

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split('|');
        const refId = (cols[rule.refIdx] || `บรรทัดที่ ${i + 1}`).trim();

        if (cols.length < rule.cols) {
          errorsFound.push([fileName, rule.dept, refId, 'COL_ERR', `จำนวนฟิลด์ไม่ครบ (${cols.length}/${rule.cols})`, rule.guide]);
          continue;
        }

        const dupKey = fileName === 'DIAGNOSIS_OPD.TXT' ? `${refId}_${cols[5]}` :
                       fileName === 'DRUG_OPD.TXT' ? `${refId}_${cols[4]}` : refId;
        if (dupCheckSet.has(dupKey)) {
          errorsFound.push([fileName, rule.dept, refId, 'DUP_1107', 'ข้อมูลซ้ำซ้อน (Duplicate Record)', rule.guide]);
        }
        dupCheckSet.add(dupKey);

        if (['DIAGNOSIS_OPD.TXT', 'DRUG_OPD.TXT'].includes(fileName) && serviceSeqSet.size > 0) {
          if (!serviceSeqSet.has(refId)) {
            errorsFound.push([fileName, rule.dept, refId, 'NO_SEQ', 'ไม่พบเลข VN/SEQ นี้ในแฟ้ม SERVICE', rule.guide]);
          }
        }

        for (const chk of rule.checks) {
          const val = (cols[chk.idx] || '').trim();
          if (chk.required && !val) {
            errorsFound.push([fileName, rule.dept, refId, 'NULL_ERR', `ไม่พบข้อมูล ${chk.name}`, rule.guide]);
          } else if (val && chk.len && val.length !== chk.len) {
            errorsFound.push([fileName, rule.dept, refId, 'LEN_ERR', `${chk.name} ความยาวไม่ถูกต้อง (${val.length} หลัก)`, rule.guide]);
          } else if (val && chk.isDate && !isValidDate8(val)) {
            errorsFound.push([fileName, rule.dept, refId, 'DATE_ERR', `รูปแบบวันที่ ${chk.name} ไม่ถูกต้อง (${val})`, rule.guide]);
          }
        }
      }
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [batchRes] = await conn.query(
        'INSERT INTO audit_batches (filename, total_errors, uploaded_by) VALUES (?, ?, ?)',
        [req.file.originalname, errorsFound.length, req.session.user.username]
      );
      const batchId = batchRes.insertId;

      if (errorsFound.length > 0) {
        const values = errorsFound.map(e => [batchId, ...e]);
        await conn.query(
          'INSERT INTO audit_errors (batch_id, file_name, dept_code, ref_id, error_code, error_msg, hosxp_guide) VALUES ?',
          [values]
        );
      }
      await conn.commit();
      res.json({ ok: true, batchId, totalErrors: errorsFound.length });
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  } catch (err) {
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในการประมวลผลไฟล์: ' + err.message });
  }
});

app.get('/api/errors', requireAuth, async (req, res) => {
  const dept = req.session.user.dept_code;
  try {
    let query = 'SELECT * FROM audit_errors ';
    const params = [];
    if (dept !== 'ALL') {
      query += 'WHERE dept_code = ? ';
      params.push(dept);
    }
    query += 'ORDER BY FIELD(status, "RESOLVED", "PENDING", "VERIFIED"), id DESC LIMIT 500';
    const [rows] = await pool.query(query, params);
    res.json({ errors: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/errors/:id/resolve', requireAuth, async (req, res) => {
  try {
    await pool.query(
      'UPDATE audit_errors SET status = "RESOLVED", resolved_at = NOW() WHERE id = ?',
      [req.params.id]
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/errors/:id/verify', requireAuth, async (req, res) => {
  if (req.session.user.dept_code !== 'ALL') return res.status(403).json({ error: 'เฉพาะ Admin' });
  try {
    await pool.query('UPDATE audit_errors SET status = "VERIFIED" WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ล้างข้อมูล Log อัตโนมัติเมื่อเกิน 30 วัน (PDPA Compliance)
setInterval(async () => {
  try {
    await pool.query('DELETE FROM audit_batches WHERE created_at < NOW() - INTERVAL 30 DAY');
    console.log('[PDPA Cleanup] ล้างประวัติข้อมูลเกิน 30 วันเรียบร้อย');
  } catch (err) {
    console.error('[PDPA Cleanup Error]', err.message);
  }
}, 24 * 60 * 60 * 1000);

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`43-File Pre-Audit Server running on http://0.0.0.0:${PORT}`);
});
