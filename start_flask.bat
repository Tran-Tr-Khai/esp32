@echo off
cd /d C:\www\ESP32\esp32

call pm2 delete esp32 2>nul

call pm2 start app.js --name esp32

call pm2 save

echo Server da duoc tai khoi dong sach se!
pause