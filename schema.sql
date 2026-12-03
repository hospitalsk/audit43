CREATE DATABASE IF NOT EXISTS audit43_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE audit43_db;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password VARCHAR(100) NOT NULL,
  dept_code VARCHAR(20) NOT NULL,
  dept_name VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_batches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  total_errors INT DEFAULT 0,
  uploaded_by VARCHAR(50),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_errors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  batch_id INT NOT NULL,
  file_name VARCHAR(50) NOT NULL,
  dept_code VARCHAR(20) NOT NULL,
  ref_id VARCHAR(50) NOT NULL COMMENT 'เก็บเฉพาะ VN หรือ AN ตามหลัก PDPA',
  error_code VARCHAR(20) NOT NULL,
  error_msg VARCHAR(255) NOT NULL,
  hosxp_guide VARCHAR(255) NOT NULL,
  status ENUM('PENDING', 'RESOLVED', 'VERIFIED') DEFAULT 'PENDING',
  resolved_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_dept_status (dept_code, status),
  INDEX idx_created (created_at),
  FOREIGN KEY (batch_id) REFERENCES audit_batches(id) ON DELETE CASCADE
);

INSERT IGNORE INTO users (username, password, dept_code, dept_name) VALUES
('admin', '1234', 'ALL', 'ศูนย์จัดเก็บข้อมูล (Admin / IT)'),
('reg', '1234', 'REG', 'งานเวชระเบียนและห้องบัตร'),
('opd', '1234', 'OPD', 'งานผู้ป่วยนอกและห้องตรวจ (OPD/ER)'),
('pharm', '1234', 'PHARM', 'กลุ่มงานเภสัชกรรม (ห้องยา)'),
('ipd', '1234', 'IPD', 'งานผู้ป่วยใน (IPD)');
