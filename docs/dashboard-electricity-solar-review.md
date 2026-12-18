# Rà soát ba trang Điện, giao diện và tổ chức CSS Solar

Đánh giá từ ảnh Solar và mã nguồn trong workspace, gồm cả các thay đổi local. Số dòng theo bản đang đọc. Chưa đo trên trình duyệt, gọi API hoặc kiểm thử với dữ liệu thật. Các bước nghiệm thu bên dưới dành cho Luna sau khi sửa.

| Tiêu chí | /electricity | /electricity/report | /electricity/kpi |
|---|---|---|---|
| Tổ chức mã | Khá, tách sơ đồ và cấu hình | Khá, trang chính còn điều phối nhiều việc | Khá, tách tính toán và hiển thị |
| Route và API | Khá, nhiều tên tham số tương đương | Khá, cần làm rõ phạm vi history | Cần chuẩn hóa kỳ và lỗi đầu vào |
| Tái sử dụng | Tốt ở WebSocket và poller | Khá, có module biểu đồ và bộ lọc kỳ | Khá, còn lặp đơn giá và tải lại dữ liệu |
| CSS và chữ | Một phần | Phụ thuộc nhiều stylesheet | Một phần, có hai bộ CSS liên quan |
| Ưu tiên bảo trì | Dữ liệu thiếu, kết nối lại | Độ mới của số liệu | Độ đầy đủ của chi phí |

## Solar · P2 · Tổ chức CSS của /solar và /popup/sol

Solar áp dụng một phần quy ước của các dashboard đã refactor. Chuẩn đối chiếu là cách tổ chức hiện có của Environment, Machine và MES. Đây là đề xuất thống nhất trong dự án.

| Hạng mục | Đánh giá | Bằng chứng và hướng sửa |
|---|---|---|
| Thư mục | Cần cải thiện | JS đã ở public/js/features/solar/. CSS vẫn ở public/css/solar.css và public/css/popup-solar.css. Gom về public/css/features/solar/solar.css và popup.css theo mẫu Environment. Giữ design-tokens.css ở gốc và các control dùng chung trong shared/. |
| Nạp stylesheet | Chưa đồng nhất | views/_layouts/main.hbs:23–34 nạp CSS dashboard theo solarPage. views/popup/popup-solar.hbs:2 nạp CSS popup trong nội dung trang. Khi di chuyển, cập nhật cả hai đường dẫn. Nếu đưa CSS popup vào head, truyền cờ từ routes/popup/index.route.js và giữ đúng thứ tự sau popup-dashboard.css. |
| Font và màu | Một phần | solar.css:13,46,151 dùng token chung. popup-solar.css:97,141,168,172 tự đặt cỡ chữ rem. Ánh xạ nhãn và chú thích về token tương ứng. Giữ cỡ riêng có chủ đích cho trình chiếu và màu phân biệt chuỗi dữ liệu. |
| Bộ lọc và tiêu đề | Một phần | views/solar/index.hbs:20–38,98–126 dùng app-filter-control, app-filter-select và app-filter-group nhưng có hai kiểu nút chuyển kỳ tại solar.css:175–212 và 452–489. Dùng cùng kiểu nút cho KPI và sản lượng. Cả biểu đồ cột và đường đều dùng solar-bar-header, nên đặt tên theo vai trò tiêu đề biểu đồ. |
| Responsive | Có quy tắc lặp | solar.css:370–381 khai báo cùng lưới 3 cột tại 1400px và 1200px. Bỏ mốc 1200px dư. Đối chiếu các media query 768/480 với container query 900/560 ở dòng 621 trở đi. Ưu tiên chiều rộng thực của vùng KPI khi sidebar thay đổi. |
| Mã dư | Có thể dọn | solar.css:167,338–367 còn .solar-zone-hint, .solar-no-data, .solar-skeleton và skeleton-shimmer. Chưa thấy ba class trong views và public/js/features. Hiện solar-page.js dùng role=status và hidden. Rà tham chiếu động trước khi xóa cả selector và animation đi kèm. |

Thứ tự thực hiện cho Luna

1. Chỉnh khoảng cách đầu card theo mục tiếp theo để dễ so ảnh trước và sau.
2. Di chuyển hai file CSS cùng các đường dẫn nạp. Kiểm tra Network khi tải mới /solar và /popup/sol, mỗi trang nhận đúng stylesheet, không 404 hoặc nạp trùng.
3. Dọn quy tắc lặp và chuẩn hóa bộ chuyển kỳ. Kiểm tra đổi tháng/năm, trạng thái đang tải, rỗng, lỗi và có dữ liệu. So sánh ở cùng chiều rộng với sidebar mở và thu, kiểm tra thêm popup trình chiếu ở 1920×1080.

## Solar · P2 · Sản lượng điện mặt trời

Ảnh cho thấy tiêu đề nằm thấp, khoảng trắng phía trên bên trái lớn hơn bên phải. Ở views/solar/index.hbs:95–130, tiêu đề và bộ lọc đã cùng hàng. public/css/solar.css:136–142,416–434 cộng 20px padding card và 4px padding header. Bộ lọc có nhãn, gap 6px và control cao 40px theo public/css/shared/filter-controls.css:2–23. Căn giữa theo cả cụm khiến tiêu đề thấp thêm khoảng nửa chênh lệch chiều cao. Margin dưới header 14px còn tạo khoảng cách trước chú giải.

- Giới hạn thay đổi trong .solar-zone-bar. Thử padding trên 12px, bỏ 4px trên header, giảm margin dưới còn 8px. Nếu vẫn thưa, đặt nhãn tháng và năm bên cạnh ô chọn khi đủ rộng để giảm chiều cao hàng. Dùng lại app-filter-group và app-filter-control. Giữ nhãn gắn với select.
- Dưới 560px đối chiếu quy tắc tại solar.css:549–614. Cho bộ lọc xuống hàng gọn, khi chọn Hàng tháng chỉ hiện năm, tránh để cột tháng rỗng. Đo từ mép card tới nhãn đầu tiên và tới tiêu đề riêng. Kiểm tra cả hai chế độ và tiêu đề Công suất bên dưới.
- Trường hợp ảnh trước chỉ có tháng 10, kiểm tra routes/solar/index.route.js phần charts/production và public/js/features/solar/solar-charts.js. Dựng trục đủ 12 tháng theo chỉ số tháng, để null ở tháng thiếu, giới hạn độ rộng cột. Khi cả kỳ trống, hiển thị thông báo có kỳ và thu gọn vùng trống. Phân biệt số 0 và lỗi tải.

## P1 · Tính chính xác và quyền truy cập

1. **Vận hành có thể hiển thị sai số đo.** public/js/features/electricity/powermeter-page.js:162–170,234–252 bỏ qua undefined nhưng ép null thành 0. Khi API phụ thất bại, nhánh fulfilled bị bỏ qua nên số trước có thể còn trên màn hình. Kiểm tra null và chuỗi trắng trước khi ép kiểu, hiển thị — cho mẫu thiếu. Khi mất nguồn, đánh dấu dữ liệu cũ hoặc thời điểm cập nhật cuối. Thử lần lượt số dương, null, 0 thật, mất kết nối và phục hồi.
2. **Báo cáo có thể giữ biểu đồ cũ sau khi làm mới.** public/js/features/electricity/report-page.js:55–70,357–394,506–565,571–707 có token chặn phản hồi cũ nhưng trendCache lưu số liệu ngày, năm và đường đối chiếu theo kỳ, thiếu hạn dùng. Nút làm mới gọi loadLocationCards rồi biểu đồ có thể đọc lại cache. Làm mới đồng bộ cả dữ liệu gốc và chuỗi tổng hợp phụ thuộc, chặn request cũ ghi cache sau khi đổi kỳ. Thử thêm mẫu trong cùng tháng rồi bấm làm mới, so thẻ, biểu đồ ngày và năm.
3. **KPI có thể tính thiếu tiền.** public/js/features/electricity/cost-analytics-calculator.js:45–96 dùng 0 khi thiếu tổng Solar hoặc dòng EVN. routes/solar/index.route.js:86–96 có thể trả success false khi thiếu dữ liệu. Hiển thị trạng thái thiếu nguồn, chỉ tính tổng đủ thành phần, giữ giá trị 0 hợp lệ. Đối chiếu tháng thiếu EVN, thiếu Solar, đủ cả hai và tháng có sản lượng bằng 0. Xác nhận quy ước tính tiền trước khi đổi công thức.
4. **Cần xác nhận quyền theo vai trò.** views/_layouts/main.hbs:146–159 giới hạn menu Điện và Solar cho ADMIN/SYSADMIN. app.js:110 và routes/electricity/index.route.js:32–47 dùng authenticate cho trang và API, trong khi routes/solar/index.route.js có authorize. Kiểm tra thêm middleware và quyền thực tế trước khi kết luận. Nếu tài khoản khác được xem Điện, kiểm tra trường hợp API Solar bị từ chối làm hỏng cả KPI. Đối chiếu quyền trang, API, WebSocket và popup dùng chung trước khi sửa.

## P2 · Route, tải dữ liệu và giao diện

- Giữ ba URL hiện có để các liên kết tiếp tục hoạt động. routes/electricity/index.route.js:32–43 đã áp dụng disableCache toàn router, bỏ lần gọi lặp trên ba GET. meter.route.js:47–96 nhận pm_location/location và granularity/interval, có thể trả dữ liệu giờ khi raw rỗng. Chuẩn hóa tham số ở đầu vào, giữ alias cho client cũ, trả thêm độ phân giải thực tế. So hợp đồng với report.route.js:82–101 trước khi cân nhắc gộp hai API lịch sử.
- routes/electricity/kpi.route.js:18–80 dùng đầu tháng hiện tại khi thiếu from dù to thuộc tháng cũ. Lấy đầu tháng theo ngày kết thúc, kiểm tra lịch, thứ tự ngày, exclude và yearMonth. Trả 400 khi sai. Chuẩn hóa lỗi 500, ghi chi tiết ở server và dọn console.log theo từng request.
- public/js/features/electricity/cost-analytics-page.js:545–640 đã có refreshToken. Năm request trong Promise.all khiến một lỗi làm mất cả ba biểu đồ. Đổi đơn vị cũng tải cả năm request. Lưu dữ liệu theo kỳ để vẽ lại khi đổi đơn vị, xử lý lỗi theo từng biểu đồ. Sửa thông báo hourly nếu biểu đồ thực tế là cân bằng theo ngày. Tập trung đơn giá 1657.5 ở một nguồn dùng chung với routes/electricity/report.route.js:43 và Solar.
- public/js/features/electricity/powermeter-page.js:274–323 dừng kết nối khi pagehide. Thử Back/Forward khi trình duyệt khôi phục trang từ bộ nhớ, kiểm tra số liệu tiếp tục chạy và chỉ có một socket. Kiểm tra đóng mở sidebar, zoom và thanh kéo ngang trong sơ đồ. Khi đóng gói cần đủ public/js/core/diagram-viewport.js và public/css/diagram-viewport.css đang ở local.
- views/electricity/report.hbs:1–6 nạp cả CSS monitor, report, analytics và popup. Kiểm kê selector đang dùng trước khi dọn. Tách phần chung của ba header và thanh chuyển trang thành partial, đưa CSS riêng về public/css/features/electricity/. Kiểm tra cả popup báo cáo khi tách. Giữ các module api-client, period-controls, report-components, report-transformers và calculator đang có.
- system-monitor.css:150,188 và electricity-cost-analytics.css:2 khai báo font riêng. Dùng token design-tokens.css cho chữ giao diện, tiêu đề trang 26px, mục 16px, nội dung và control 14px, chú thích 12px. Đo nhãn trong SVG riêng để tránh lệch tọa độ. Dùng chung kiểu bộ lọc, trạng thái tải, rỗng và lỗi. Kiểm tra nhãn dài VI/EN, số tiền lớn, tràn ngang và khoảng cuối trang.

Xem [quy chuẩn thiết kế chung toàn website](website-design-system.md) và ví dụ đối chiếu Solar với ERPMRO.

## Thứ tự bàn giao

1. Xác nhận quyền, sửa dữ liệu thiếu và cache. Đối chiếu cùng kỳ giữa ba trang và bản xuất Excel.
2. Chỉnh khoảng cách Solar riêng. Kiểm tra 360, 390, 768, 1366 và 1920px, sidebar mở/thu và zoom 80–150%.
3. Chuẩn hóa API, tách CSS và mã dùng chung theo từng trang. Kiểm tra đổi kỳ liên tục, lỗi một nguồn và phục hồi. Ghi lại kết quả thực tế và ảnh trước/sau cho từng trang.
