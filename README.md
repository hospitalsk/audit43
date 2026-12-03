# ระบบ Pre-Audit 43 แฟ้ม แยกตามแผนก (LAN / PDPA Safe)

ระบบเว็บตรวจสอบคุณภาพข้อมูล 43 แฟ้ม (โครงสร้าง v.2.4) ก่อนนำส่ง HDC ออกแบบมาเพื่อทำงานภายในเครือข่าย LAN ของโรงพยาบาลโดยไม่ต้องยุ่งกับ Server หลักของ HOSxP

## โครงสร้างไฟล์
- `server.js` — Backend API (Node.js + Express) ตรวจไฟล์ ZIP 43 แฟ้มและลบ Log อัตโนมัติทุก 30 วัน
- `public/index.html` — หน้าเว็บ Dashboard แยกสิทธิ์รายแผนก (`admin`, `reg`, `opd`, `pharm`, `ipd`)
- `schema.sql` — โครงสร้างฐานข้อมูล MariaDB และบัญชีผู้ใช้เริ่มต้น (รหัสผ่านเริ่มต้น: `1234`)
- `install.sh` — สคริปต์ติดตั้งอัตโนมัติสำหรับ AlmaLinux

## วิธีติดตั้งบน AlmaLinux
```bash
cd /srv/audit43
chmod +x install.sh
./install.sh
```
