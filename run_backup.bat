@echo off

chcp 65001 >NUL

set LOG_FILE="C:\www\ESP32\esp32\sql\backup_log.txt"

echo ---------------------------------------------------------- >> %LOG_FILE%
echo [START] Job bat dau luc: %date% %time% >> %LOG_FILE%

set SERVER_NAME=192.168.100.10
set DB_NAME=ESP32
set SQL_FILE="C:\www\ESP32\esp32\sql\backup.sql"

set DB_USER=sa
set DB_PASS=123456

sqlcmd -S %SERVER_NAME% -d %DB_NAME% -U %DB_USER% -P %DB_PASS% -i %SQL_FILE% -W >> %LOG_FILE% 2>&1

echo. >> %LOG_FILE%
echo [END] Job ket thuc luc: %date% %time% >> %LOG_FILE%