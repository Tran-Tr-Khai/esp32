# Nguồn dữ liệu ERPMRO hiện tại

Cập nhật ngày 25/12/2026. Tài liệu này là nguồn tham chiếu hiện hành; `architecture-plan.md` và `06-repair-source-audit.md` là tài liệu lịch sử.

## PostgreSQL và disk

- `models/erpmro` chứa truy vấn PostgreSQL cho danh mục máy, vật tư, lịch sử bảo trì và tài liệu.
- Trang tổng quan, máy, vật tư, lịch sử bảo trì và tài liệu đọc dữ liệu nghiệp vụ từ PostgreSQL.
- Ảnh và file tài liệu lưu trên disk; PostgreSQL giữ metadata và khóa file tương đối.

## JSON còn dùng

Plan và work order mặc định vẫn chạy trên JSON để phục vụ demo. `ERPMRO_PM_SOURCE` chọn nguồn cho riêng hai luồng này; mặc định là `json`. Ở chế độ JSON, `workflow-data-source.js` ghép plan/work order trong fixture và file lưu thay đổi với catalog PostgreSQL, đối chiếu máy theo mã thiết bị để tránh phụ thuộc vào ID fixture cũ.

Khi sếp duyệt chuyển nguồn, đặt `ERPMRO_PM_SOURCE=postgres`. Ở chế độ này plan, assignment, checklist, work order và kết quả checklist đều đọc/ghi PostgreSQL; catalog máy và phụ tùng tiếp tục dùng PostgreSQL như hiện tại. Ứng dụng không tự chép dữ liệu JSON vào PostgreSQL. Vì vậy hãy tạo schema trước và nhập dữ liệu cần giữ bằng quy trình migration riêng rồi mới bật biến môi trường. Sau khi xác nhận dữ liệu PostgreSQL đầy đủ, mới có thể gỡ các file JSON PM khỏi volume.

Khi triển khai PM, cấp `mockup-data.json` qua `ERPMRO_WORKFLOW_FIXTURE_FILE` hoặc `ERPMRO_WORKFLOW_DATA_DIR`. Các script cũ gọi getMaintenanceData mặc định vẫn cần `imported-parts-catalog.json` qua `ERPMRO_PARTS_CATALOG_FILE` hoặc cùng thư mục đầu vào. Xem [hướng dẫn server](server-deploy.md). `plans.json` và `work-orders.json` được lưu trong thư mục `workflow` dưới `ERPMRO_DATA_DIR` (mặc định `/erpmro-data` trong Docker). Hãy mount volume bền vững cho thư mục này và sao lưu/khôi phục cả hai file cùng dữ liệu đầu vào. Nếu volume workflow chưa có file mới, ứng dụng vẫn đọc dữ liệu cũ trong `var/erpmro` và chuyển sang file mới ở lần ghi tiếp theo.

Các JSON lịch sử sửa chữa không còn là nguồn chạy trang. Lịch sử hiện lấy từ PostgreSQL; một số script nhập/chuyển dữ liệu cũ vẫn đọc hoặc ghi chúng để phục hồi staging. Giữ lại các file này như bản sao migration cho đến khi quy trình migration được thay thế.

## Vì sao vẫn có `services/erpmro`

`services/erpmro` chứa nghiệp vụ ngoài câu lệnh SQL: kiểm tra dữ liệu, nhập Google Sheets, dựng dữ liệu cho giao diện, thống kê, xử lý ảnh/tài liệu và phân trang/sắp xếp. Truy vấn SQL nằm trong `models/erpmro`. `plan-store.js` và `work-order-store.js` giữ chung validation và chọn nơi lưu theo `ERPMRO_PM_SOURCE`, nên UI và quy tắc nghiệp vụ không phải tách thành hai bản.
