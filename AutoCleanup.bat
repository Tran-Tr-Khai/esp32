@echo off
chcp 65001 >NUL

set LOG_FILE="C:\www\ESP32\esp32\sql\cleanup_log.txt"

set SERVER_NAME=192.168.100.10
set DB_NAME=powermeter

set DB_USER=sa
set DB_PASS=123456

echo ---------------------------------------------------------- >> %LOG_FILE%
echo [START] Job AutoCleanup bat dau luc: %date% %time% >> %LOG_FILE%

sqlcmd -S %SERVER_NAME% -d %DB_NAME% -U %DB_USER% -P %DB_PASS% -Q "EXEC AutoCleanup_RealtimeData" -W >> %LOG_FILE% 2>&1

echo. >> %LOG_FILE%
echo [END] Job AutoCleanup ket thuc luc: %date% %time% >> %LOG_FILE%