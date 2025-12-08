@echo off
:: Chuyen font sang UTF-8 de ghi log tieng Viet khong bi loi
chcp 65001 >NUL

:: 1. CẤU HÌNH ĐƯỜNG DẪN VÀ DATABASE
:: Bạn nhớ đảm bảo thư mục này đã tồn tại
set LOG_FILE="C:\www\ESP32\esp32\sql\cleanup_log.txt"

set SERVER_NAME=192.168.100.10
set DB_NAME=powermeter

:: 2. GHI LOG BẮT ĐẦU
echo ---------------------------------------------------------- >> %LOG_FILE%
echo [START] Job AutoCleanup bat dau luc: %date% %time% >> %LOG_FILE%

:: 3. THỰC THI LỆNH SQL
:: Giải thích tham số:
:: -S : Server IP/Name
:: -d : Database Name
:: -E : Kết nối tin cậy (Windows Authentication - không cần pass nếu user chạy win có quyền)
:: -Q : Chạy câu lệnh Query trực tiếp (Thay vì dùng file .sql)
:: -W : Xóa khoảng trắng thừa (giúp log gọn hơn)
:: 2>&1 : Ghi cả lỗi (nếu có) vào file log chung
sqlcmd -S %SERVER_NAME% -d %DB_NAME% -E -Q "EXEC AutoCleanup_RealtimeData" -W >> %LOG_FILE% 2>&1

:: 4. GHI LOG KẾT THÚC
echo. >> %LOG_FILE%
echo [END] Job AutoCleanup ket thuc luc: %date% %time% >> %LOG_FILE%