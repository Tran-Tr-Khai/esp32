@echo off
:: Chuyen font sang UTF-8
chcp 65001 >NUL

:: Cấu hình đường dẫn file log
set LOG_FILE="C:\www\ESP32\esp32\sql\backup_log.txt"

:: Ghi thời gian bắt đầu vào log
echo ---------------------------------------------------------- >> %LOG_FILE%
echo [START] Job bat dau luc: %date% %time% >> %LOG_FILE%

:: Cấu hình SQL
set SERVER_NAME=192.168.100.10
set DB_NAME=ESP32
set SQL_FILE="C:\www\ESP32\esp32\sql\backup.sql"

:: Chạy lệnh và GHI TOÀN BỘ KẾT QUẢ VÀO FILE LOG (kể cả lỗi)
:: Ky hieu ">>" nghia la ghi noi tiep
:: Ky hieu "2>&1" nghia la ghi ca loi (Error) vao log
sqlcmd -S %SERVER_NAME% -d %DB_NAME% -E -i %SQL_FILE% -W >> %LOG_FILE% 2>&1

:: Ghi thời gian kết thúc
echo. >> %LOG_FILE%
echo [END] Job ket thuc luc: %date% %time% >> %LOG_FILE%