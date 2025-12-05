@echo off
cd /d C:\www\ESP32\esp32

REM Kiểm tra xem app có tên "esp32" đã tồn tại trong PM2 chưa
pm2 describe esp32 >nul 2>&1

IF %ERRORLEVEL% NEQ 0 (
    echo [INFO] App chua chay, dang khoi tao moi...
    pm2 start app.js --name esp32
) ELSE (
    echo [INFO] App dang chay, dang khoi dong lai (reload code)...
    pm2 reload esp32
)

pm2 save
echo.
echo === DA XONG! ===
pause