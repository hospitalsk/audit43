#!/bin/bash
set -e

echo "=== [1/6] อัปเดตระบบและติดตั้งเครื่องมือพื้นฐาน ==="
sudo dnf update -y
sudo dnf install -y unzip curl tar nano

echo "=== [2/6] ติดตั้ง Node.js 22 และ PM2 ==="
sudo dnf module reset nodejs -y || true
sudo dnf module enable nodejs:22 -y
sudo dnf install -y nodejs
sudo npm install -g pm2

echo "=== [3/6] ติดตั้งและเปิดใช้งาน MariaDB ==="
sudo dnf install -y mariadb-server
sudo systemctl enable --now mariadb

echo "=== [4/6] ตั้งค่าไฟล์ .env และฐานข้อมูล ==="
if [ ! -f .env ]; then
  cp .env.example .env
fi
source .env

sudo mysql -e "ALTER USER 'root'@'localhost' IDENTIFIED BY '${DB_PASS}'; FLUSH PRIVILEGES;" 2>/dev/null || true
mysql -u root -p"${DB_PASS}" < schema.sql

echo "=== [5/6] ติดตั้งแพ็กเกจ Node.js และเปิด Firewall ==="
npm install
sudo firewall-cmd --permanent --add-port=${PORT}/tcp || true
sudo firewall-cmd --reload || true

echo "=== [6/6] สั่งรันระบบด้วย PM2 ==="
pm2 delete audit43 2>/dev/null || true
pm2 start server.js --name "audit43"
pm2 save
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u $USER --hp $HOME || true

IP_ADDR=$(hostname -I | awk '{print $1}')
echo "======================================================"
echo "✅ ติดตั้งเสร็จสมบูรณ์! เปิดเบราว์เซอร์ไปที่:"
echo "👉 http://${IP_ADDR}:${PORT}"
echo "======================================================"
