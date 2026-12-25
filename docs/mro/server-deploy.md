# Cập nhật ERPMRO qua dịch vụ ui

Dùng docker-compose.yml và DEPLOY.md trong repo server. Trên máy phát triển, repo đó ở `D:\pj\server`. Dịch vụ ui đọc .env của repo giao diện và gắn ERPMRO_DATA_HOST_DIR vào /erpmro-data.

1. Kiểm tra UI_BUILD_CONTEXT trên máy đích và cập nhật đúng repo giao diện. Máy phát triển dùng `../esp32_1/esp32`.
2. Sao lưu dữ liệu trước khi cập nhật. Kiểm tra plans.json và work-orders.json trong thư mục workflow của volume hiện có. Nếu dữ liệu cũ còn ở var/erpmro, sao lưu và chuyển các file còn thiếu trước khi thay container.
3. Nếu chưa cấp file đầu vào PM, có thể đặt mockup-data.json trong thư mục workflow của volume và khai báo `ERPMRO_WORKFLOW_FIXTURE_FILE=/erpmro-data/workflow/mockup-data.json` trong .env của UI. Thư mục docs bị loại khỏi image.
4. Từ repo server, dùng `./iot stage ui` cho staging hoặc `./iot deploy ui` cho Linux production. Dùng `./iot status` để xem trạng thái. Cập nhật riêng ui không sao lưu DB hay chạy migration. Nếu đổi schema, theo quy trình cập nhật toàn bộ trong DEPLOY.md.

## Nguồn plan/work order

- Khi demo, để `ERPMRO_PM_SOURCE=json` trong `.env` của UI (đây cũng là mặc định). Giữ fixture JSON và volume workflow như các bước trên.
- Khi chuyển sang PostgreSQL, trước tiên tạo sáu bảng PM bằng `sql/erpmro/pm-schema.sql` trên DB đã có `sql/erpmro/schema.sql`. Với DB đã có bộ bảng PM cũ, áp dụng thêm `sql/erpmro/pm-workflow-schema-update.sql` để bổ sung cột checklist đo lường và mở giới hạn tên plan.
- Chỉ sau khi DB có đủ catalog máy/phụ tùng và dữ liệu PM cần giữ, đổi `.env` UI thành `ERPMRO_PM_SOURCE=postgres`, rồi triển khai UI. Ứng dụng không tự nhập dữ liệu từ JSON.
- Chuyển ngược demo bằng `ERPMRO_PM_SOURCE=json`. Không xóa JSON cho đến khi xác nhận bản PostgreSQL đã đầy đủ và đã sao lưu.
