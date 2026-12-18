# Rà soát và kết quả commit dashboard

## Kết quả gom commit

- `8d81506` — giao diện, CSS, component dùng chung và các tài nguyên liên quan.
- `bf035d3` — logic điện, dữ liệu thiếu, tháng tải lỗi và cache biểu đồ năm.
- `83a8981` — kiểm tra ngày và phân quyền WebSocket điện.
- `fec722e` — bảo vệ chỉnh sửa Asset ERPMRO khi import.
- Tài liệu dashboard và design system thuộc commit thứ năm trong chuỗi.

Các file ERPMRO Plan và Work Order cùng tài liệu `docs/mro/` đang nằm ngoài các commit này. Chưa chạy ứng dụng hoặc kiểm tra giao diện trực tiếp sau khi gom.

## Cập nhật sau khi xử lý

- Lỗi truy vấn trong `getMonthlyDailyCostBreakdown` nay được chuyển lên route. API tháng trả HTTP 500 với thông báo chung, thay vì giả làm tháng không có dữ liệu.
- Khi một trong hai trạm thiếu dữ liệu, API trả `dataStatus: incomplete`, `missingSources` và `total: null`. Biểu đồ không hiển thị tổng một phần. Khi cả hai trạm rỗng, trạng thái là `empty`. Số đo bằng 0 trong các dòng có dữ liệu vẫn là dữ liệu hợp lệ.
- Báo cáo điện hiển thị thông báo thiếu nguồn cho một tháng và ghi rõ tháng thiếu trong biểu đồ năm. Thông báo cũ được xóa khi đổi kỳ.
- Popup điện kiểm tra `dataStatus`, `hasData` và `total` trước khi định dạng. Trạng thái thiếu hoặc rỗng hiển thị `--` cùng thông báo tương ứng, không bị đổi thành `0 kWh`.
- Biểu đồ năm dùng `Promise.allSettled()` cho 12 tháng. Tháng truy vấn lỗi được đánh dấu riêng; dữ liệu các tháng tải thành công vẫn được hiển thị và ghi chú nêu tháng lỗi.
- Đã xóa selector KPI và donut không còn sử dụng trong `public/css/features/water/popup-water.css`.
- Các file phụ thuộc được nêu dưới đây đã được gom vào commit giao diện hoặc commit điện tương ứng.
- Sau lượt sửa mới nhất, `node --check` đã qua cho các file JavaScript điện liên quan và `git diff --check` không phát hiện lỗi whitespace. Chưa kiểm tra API thật hoặc giao diện trên trình duyệt.

Ngày 18/12/2026 · Rà soát tĩnh có chọn lọc trên thư mục làm việc so với HEAD. Người dùng đã xem UI và xác nhận popup ổn. Chưa chạy lint, kiểm thử tự động, trình duyệt hoặc dựng lại từ bản Git sạch.

## Quyết định sau khi rà lại

Hai lỗi điện trong báo cáo đã được xử lý theo hợp đồng API hiện tại. Khi một tháng tải lỗi, kết quả biểu đồ năm không được lưu vào cache. Các tháng tải thành công vẫn được cache riêng trong 60 giây, để lần tải tiếp theo chỉ yêu cầu lại tháng lỗi.

## Những điểm cần xử lý

### Ưu tiên cao — Thiếu file khi đưa lên Git

Trước khi gom, `git status --short -uall` ghi nhận 68 file sửa, 17 file xóa, 55 file chưa theo dõi và 0 file staged. Con số 32 trước đó đếm cả thư mục gộp. Các file tài nguyên mới đã được đưa vào commit theo nhóm.

| Nơi sử dụng | Phụ thuộc cần đưa cùng | Hậu quả nếu thiếu |
| --- | --- | --- |
| views/_layouts/main.hbs, views/account/login.hbs | public/css/vendor/app.css và các CSS mới mà từng layout nạp | Mất giao diện nền |
| utils/express-engine.js:7 và 6 trang điện, nước | views/shared/partials/system-monitor-page-header.hbs | Handlebars lỗi khi render |
| routes/electricity/kpi.route.js:15, meter.route.js:12 | utils/date-key.js | Node có thể không khởi động được |
| Solar, điện, nước, môi trường | public/js/core/energy-pricing.js, diagram-viewport.js, empty-state.js cùng CSS tương ứng | Trình duyệt dừng tải module phụ thuộc |

Trước khi chốt, đối chiếu danh sách staged với các import, link CSS và partial. Kiểm tra cả file trong public/css/features và public/css/shared. Không thêm cả thư mục docs hoặc ERPMRO chỉ để gom đủ file.

### Đã xử lý — Báo cáo điện phân biệt thiếu nguồn, rỗng và lỗi truy vấn

- Truy vấn tháng lỗi được chuyển lên route thay vì giả thành mảng rỗng. API đánh dấu `incomplete` khi thiếu một nguồn và chỉ trả tổng khi đủ nguồn.
- Popup tháng kiểm tra `dataStatus`, `hasData` và `total`; thiếu hoặc rỗng sẽ hiện `--` kèm thông báo, còn số 0 từ dữ liệu hợp lệ vẫn được giữ.
- Biểu đồ năm dùng `Promise.allSettled()` cho từng tháng. Lỗi của một tháng không làm mất dữ liệu các tháng tải thành công; tháng lỗi được ghi trong cảnh báo chất lượng dữ liệu.
- Đã xác nhận cú pháp và whitespace sau lượt sửa. Cần kiểm tra lại với API thật và trên trình duyệt trước khi push.

## Những phần có bằng chứng tái sử dụng tốt

- Popup Environment, Solar và Water cùng bật dashboardModals tại `routes/popup/index.route.js:41,57,71`. CSS chung ẩn modal đóng và dùng position fixed khi mở. Đây là thay đổi trực tiếp xử lý khoảng trống dưới camera.
- Ba trang điện và ba template nước dùng cùng partial header. Sơ đồ điện, nước, cảnh báo cùng gọi setupDiagramViewport.
- Solar, Water và Environment dùng app-dashboard-card. Nhiều trang dùng renderEmptyState, tạo nội dung bằng textContent.
- `public/js/features/water/water-report-page.js:129,256` dùng mã yêu cầu cho KPI và biểu đồ để bỏ qua phản hồi cũ khi đổi bộ lọc nhanh.
- WebSocket điện kiểm tra ADMIN và SYSADMIN giống route HTTP. Đây là thay đổi quyền truy cập cần xem riêng khi chốt.

## Phạm vi gom commit

1. `refactor(ui): share dashboard styles and migrate assets` — CSS, layout, view, popup, camera, sidebar, biểu đồ, JS của Environment, Solar và Water, cùng partial dùng chung. Bao gồm CSS và layout ERPMRO đang dùng cho Dashboard và Asset.
2. `fix(electricity): preserve readings and retry failed months` — Model điện, JS báo cáo và popup, giá điện dùng chung, bản dịch và route báo cáo. File `index.route.js` trong commit này cũng chứa phân quyền HTTP.
3. `fix(electricity): validate dates and guard WebSocket access` — Kiểm tra ngày trong KPI và meter, quyền WebSocket và `utils/date-key.js`.
4. `fix(erpmro): protect manual asset changes during import` — Model Asset và bước xem trước import.
5. `docs: record dashboard and design system reviews` — Tài liệu dashboard và design system.

### Để lại trong thư mục làm việc cho Plan và Work Order

- `public/css/erpmro/plan.css`, `public/js/erpmro/plan-create.js`, `views/erpmro/plan.hbs` và ba partial mới `views/erpmro/partials/pm-*.hbs`.
- `routes/erpmro/maintenance-plan.route.js`, `routes/erpmro/work-order.route.js`.
- `services/erpmro/plan-store.js`, `plan-view.js`, `work-order-image.js`, `work-order-store.js` và `data-source.js` trong cùng thư mục. File data-source.js nhập cả hai store. Giữ nguyên database-data-source.js đang phục vụ dashboard.

Trước mỗi commit, đã xem `git diff --cached --name-status` và `git diff --cached --check`. Sau commit tài liệu, dùng `git status --short -uall` để đối chiếu các file Plan, Work Order và tài liệu MRO còn lại.

## Các tình huống cần xác nhận trước khi push

- Từ bản checkout sạch, khởi động ứng dụng, mở login và các trang điện, nước. Kiểm tra lỗi partial, import và tài nguyên 404.
- Mở rồi đóng camera cả ba popup, cuộn đến cuối trước và sau khi mở. Thử trên desktop và mobile.
- Báo cáo điện với đủ hai trạm, thiếu một trạm, cả hai rỗng, số đo bằng 0 và truy vấn lỗi. Đối chiếu tổng với biểu đồ và thông báo.
- Đổi bộ lọc nhanh, chuyển tab rồi quay lại, đóng mở sidebar, kiểm tra biểu đồ và sơ đồ. Xác nhận WebSocket điện với tài khoản được phép và không được phép.

Đây là danh sách đề xuất kiểm tra, chưa phải kết quả chạy thử. Phạm vi rà soát không bao gồm toàn bộ logic nghiệp vụ ERPMRO, xuất Excel và luồng camera trực tiếp.
