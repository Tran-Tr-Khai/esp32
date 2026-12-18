# Rà soát và xử lý Environment, Weaving, Tenter

## Phạm vi

Chỉ xử lý bốn trang đã nêu: `/environment`, `/popup/env`, `/machine/weaving` và `/tenter-realtime`. Không sửa PM/work-order, ERPMRO hoặc các dashboard khác. Các route và cấu trúc API đang được dùng trên server được giữ nguyên.

## Kết quả xử lý

### Weaving

- Chuyển JavaScript khỏi `views/machine/index.hbs` vào `public/js/features/machine/weaving/`. Tách phần dashboard máy và báo cáo thành `weaving-dashboard.js` và `weaving-report.js`; `weaving-page.js` còn khoảng 550 dòng và chủ yếu điều phối trang.
- Gom endpoint Weaving vào `weaving-api.js`; chuyển timeline, tiện ích và sơ đồ dây chuyền thành module có import/export rõ ràng. CSS Weaving được đưa vào `public/css/features/machine/` và chỉ nạp trên trang Weaving.
- Sửa nút máy hiệu suất thấp: bỏ `onclick` gọi hàm không tồn tại, dùng listener và `data-machine-dashboard-id`; đóng báo cáo trước rồi mở đúng popup máy. ID được chuẩn hóa trước khi so sánh query URL để `001` và `1` không tạo hai máy khác nhau.
- Bộ làm mới 15 phút dùng lại bộ lọc đã áp dụng. Tiêu đề popup và bảng báo cáo đọc cùng bộ lọc/kết quả; sửa ô lọc nhưng chưa áp dụng không làm thay đổi kỳ báo cáo.
- Thêm phiên bản request cho báo cáo, KPI máy, lịch tháng và timeline. Phản hồi cũ không ghi đè máy/kỳ mới. Báo cáo hiển thị trạng thái đang tải và chỉ dùng dữ liệu cùng bộ lọc đang chọn. Ngày không hợp lệ xóa các KPI liên quan và timeline; lỗi tải KPI cũng xóa số cũ.
- Tách timer lọc ngày và lọc tháng để thay đổi một bộ lọc không hủy lần cập nhật của bộ còn lại.
- Xóa mã chết được xác nhận: danh sách trạng thái không dùng, các cập nhật vào `machine-count-info`/`total-running` không có phần tử, tập ID chỉ ghi không đọc, helper định dạng trùng, biến phản hồi không dùng, log tạm và CSS không còn tham chiếu.
- Xóa `public/css/machine-fullscreen.css` sau khi rà soát toàn repo không thấy nơi nạp file. Xóa các selector header không dùng trong CSS Weaving.

### Environment

- Trang chính và popup chỉ còn dùng WebSocket `/environment/realtime`. Bỏ nhánh `/ws/environment` không được gọi và toàn bộ mapper snapshot phía trình duyệt chỉ phục vụ nhánh đó.
- Thêm số thứ tự cho request chart, danh sách sensor và bảng dữ liệu. Kết quả cũ bị bỏ qua khi chọn nhà máy, sensor, vị trí hoặc ngày liên tục; bảng có trạng thái tải/lỗi để không hiển thị nhầm dữ liệu cũ dưới bộ lọc mới.
- Hai trang giữ một tham chiếu tới client đang chạy. Popup dừng đúng client khi rời trang; khi trình duyệt khôi phục trang từ back-forward cache, client được khởi động lại.
- Chuyển stylesheet Environment vào điều kiện tải ở `<head>` theo đúng route, thay vì đặt link CSS trong nội dung view.
- Màu bốn series biểu đồ và các số đo tương ứng đọc từ design token chung, giữ nguyên màu hiện tại.

### Tenter

- Đưa CSS vào `public/css/features/machine/tenter.css` và nạp theo route trong `<head>`.
- Thay WebSocket tự quản lý bằng `createWebSocketClient` dùng chung. Giữ route `/ws/tenter-status`, hỗ trợ cả payload bridge lẫn snapshot tương thích, giữ snapshot PostgreSQL dự phòng và backoff tăng dần tối đa 10 giây.
- Gộp snapshot đang chạy và bỏ request snapshot mới nếu một lần vừa hoàn tất trong 5 giây, tránh gọi lặp khi trang vừa mở và WebSocket kết nối ngay sau đó.
- Chuyển `tenter-page.js`, `tenter-trends.js` và `tenter-3d.js` vào `public/js/features/machine/tenter/` để toàn bộ JavaScript và CSS Tenter cùng nằm dưới nhóm Machine.
- Khi ảnh layout cũng lỗi, ẩn ảnh hỏng và hiển thị chú thích thay vì gán sang file placeholder không tồn tại.
- Nối font, màu nhấn, màu chữ và viền nền của Tenter vào design token chung; các màu trạng thái và cỡ chữ riêng cho số liệu vẫn giữ ý nghĩa riêng.

## Đánh giá route và hợp đồng API

| Khu vực | Đánh giá | Quyết định |
|---|---|---|
| `/environment`, `/popup/env` | Tên trang rõ; `/popup/env` là tên ngắn nhưng đã được dùng cho luồng trình chiếu | Giữ URL |
| `/machine/weaving?machine=:id` | Hợp lý cho popup máy có thể mở bằng link | Giữ URL và query |
| `/machine/api/weaving/workshop-2/performance` | Resource/action rõ và nhất quán với API máy | Giữ URL |
| `/machine/api/weaving/machines/:id/{performance,timeline,monthly-performance}` | Có resource máy và hành động cụ thể | Giữ URL |
| `/tenter-realtime`, `/tenter-realtime/api/snapshot` | Mô tả đúng trang realtime và snapshot | Giữ URL |
| `/environment/realtime`, `/ws/machine-status`, `/ws/tenter-status` | Prefix WebSocket chưa đồng nhất | Chưa đổi để tránh ảnh hưởng proxy, xác thực và URL đang chạy |

Các alias API cũ của Environment và Weaving cũng được giữ. Chưa có log sử dụng đủ để xác nhận không còn client/bookmark gọi alias; đổi tên route không phải điều kiện để sửa các lỗi trên.

## Tổ chức, tái sử dụng và giao diện

- Environment đã có cấu trúc feature cho page, popup, API, chart và helper dùng chung; đợt này bỏ nhánh realtime trùng và để stylesheet nạp theo route.
- Weaving và Tenter giờ nằm trong cùng nhóm `features/machine`, nhưng từng feature giữ logic riêng. Weaving có module page, dashboard, report, API, timeline, layout và utility. Tenter dùng WebSocket client chung.
- `design-tokens.css` tiếp tục là nguồn token chung. Environment chart dùng token series; Machine và Tenter dùng token typography/màu nền cơ bản. Những màu trạng thái, số KPI, biểu đồ và 3D có ngữ nghĩa riêng không bị ép dùng chung component.
- `weaving-page.js` vẫn là module điều phối overview, realtime và URL. Dashboard và báo cáo đã tách thành module riêng, đồng thời chia sẻ API, timeline, layout và utility qua import.

## Phần giữ nguyên

- Chưa đổi công thức nghiệp vụ `252 / 360` hoặc điều kiện tính hiệu suất. Cần chủ sở hữu dữ liệu xác nhận ý nghĩa của tổng máy, máy có IoT và máy đủ điều kiện; mã hiện tại không đủ cơ sở để tự chọn công thức đúng.
- Không đổi cấu trúc route backend, tên bảng, truy vấn dữ liệu, collector hoặc payload đang chạy trên server.
- Không gộp chart Environment với timeline Weaving hoặc trend Tenter: chúng có dữ liệu, tương tác và cách biểu diễn khác nhau. Phần tái sử dụng nằm ở token, client WebSocket, API wrapper và tiện ích phù hợp.

## Xác minh

Đã rà lại tham chiếu asset cũ và các tên hàm bị bỏ; không còn tham chiếu tới CSS fullscreen đã xóa, placeholder Tenter cũ, nhánh WebSocket Environment cũ ở frontend, `openMachineModal` hoặc các đường dẫn JS Tenter cũ. Cú pháp của 26 file JavaScript thuộc `core`, Environment và Machine đã qua `node --check`; các import nội bộ đều trỏ tới file tồn tại. `git diff --check` không báo lỗi whitespace; Git có cảnh báo chuẩn hóa LF/CRLF trên các file đang thay đổi. Chưa chạy ứng dụng hoặc kiểm tra giao diện trên browser.

## Kiểm tra bổ sung: phản hồi API đến sai thứ tự

Hai lỗi được nêu ở lượt rà soát là các tình huống tải dữ liệu đồng thời, không phải lỗi xảy ra mỗi lần mở trang:

- Weaving: khi đổi máy/tháng, lịch mới được tải. Nếu request lỗi, trước đây lịch đã hiển thị của máy/tháng trước vẫn nằm nguyên dưới bộ lọc mới. Giờ lịch cũ được thay bằng trạng thái đang tải; nếu tải lỗi, hiển thị trạng thái lỗi. Request cũ vẫn bị bỏ qua bằng số thứ tự đã có.
- Environment popup: tải ban đầu, nút làm mới và bộ làm mới định kỳ có thể gửi nhiều request cho cùng một biểu đồ. Nếu request cũ trả về sau request mới, trước đây nó có thể vẽ đè dữ liệu mới. Giờ mỗi biểu đồ có số thứ tự riêng và chỉ kết quả của request mới nhất được cập nhật biểu đồ hoặc trạng thái lỗi.

Đã kiểm tra cú pháp các JavaScript được sửa. Chưa kiểm tra tương tác trên trình duyệt.
