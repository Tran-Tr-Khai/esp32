# Quy chuẩn thiết kế chung toàn website

## Phạm vi cho Luna

Đây là quy chuẩn **toàn website**, không thuộc riêng Electricity/Solar hay bất kỳ feature nào. Áp dụng cho dashboard, ERPMRO, sidebar, bảng, biểu mẫu, popup, trang trình chiếu và các màn hình mới. Lấy Tổng quan ERPMRO làm mẫu về độ đậm và phân cấp chữ. Solar chỉ là trang đầu tiên được dùng để đối chiếu; các feature khác cần được chuyển dần sang cùng nguồn token.

### Nguyên tắc dùng token chung

- `public/css/design-tokens.css` là nguồn chuẩn duy nhất cho typography, màu trung tính, khoảng cách, bo góc và viền dùng chung. Không tạo một bản token riêng trong `features/electricity`, `features/solar` hoặc feature khác chỉ để khớp một trang.
- Chỉ thêm fallback trong `var(--token, fallback)` khi stylesheet thật sự cần chạy độc lập nếu token không được nạp. Các layout hiện tại luôn nạp `design-tokens.css`, nên không lặp cùng giá trị literal ở fallback.
- Các alias như `--mro-*` được phép tồn tại để giữ tương thích, nhưng phải tham chiếu token chung khi chúng cùng ý nghĩa; không để giá trị cùng vai trò lệch nhau giữa các alias.
- CSS của feature chỉ giữ bố cục, màu dữ liệu/biểu đồ và ngoại lệ có chủ ý. Tiêu đề trang, tiêu đề khối, nhãn KPI, giá trị KPI, nội dung, tiêu đề bảng và chú thích phải dùng token/class chung.
- Mỗi lượt chuyển đổi có thể tập trung vào một feature để giảm rủi ro, nhưng tiêu chuẩn và kết quả cuối cùng vẫn áp dụng toàn website. Ghi rõ feature đã chuyển và feature còn chờ; không xem thay đổi tại Solar là hoàn tất quy chuẩn chung.
- Nếu một màn hình cần khác chuẩn (ví dụ nội dung slide, sơ đồ hoặc số lớn phục vụ trình chiếu), ghi selector/màn hình và lý do cụ thể thay vì thay đổi token chung để phục vụ một ngoại lệ.

### Trạng thái triển khai trong workspace

- Đã bổ sung token theo vai trò chữ và màu trung tính vào `public/css/design-tokens.css`; alias ERPMRO tham chiếu lại nguồn chung.
- Đã bắt đầu áp dụng class/token chung cho tiêu đề trang của Environment, Machine, Solar, Camera, Điện và Nước; KPI Solar, báo cáo dùng chung Điện/Nước, tiêu đề popup dùng stylesheet chung và một số thành phần Environment/ERPMRO.
- Đây là nền tảng và đợt chuyển đầu, **chưa phải hoàn tất chuẩn hóa toàn website**. Các trang còn lại, popup, nội dung bảng và cấu hình font trong biểu đồ vẫn cần được kiểm kê/chuyển theo cùng chuẩn.
- Chưa xác nhận hiển thị trên trình duyệt sau các thay đổi local. Luna cần so sánh thực tế và cập nhật danh sách trang đã nghiệm thu.

## Phân cấp chữ đề xuất

| Vai trò | Cỡ chữ desktop | Độ đậm |
|---|---|---|
| Tiêu đề trang | 26px | 600 |
| Tiêu đề khối, popup | 16px | 600 |
| Nhãn KPI | 14px | 600 |
| Giá trị KPI | 26–30px | 500–600 tùy độ rõ thực tế |
| Nội dung, giá trị bộ lọc, ô bảng | 14px | 400 |
| Tiêu đề cột | 13px | 600 |
| Chú thích, đơn vị | 12px | 400 |

Tiêu đề trang dùng line-height 1.25, letter-spacing -0.02em và màu tham chiếu #373a40. Dùng màu văn bản phụ cho chú thích. Giữ màu trạng thái có ý nghĩa nghiệp vụ. Hạn chế viết hoa toàn bộ nhãn. Điều chỉnh kích thước theo không gian trên mobile và khoảng cách đọc của màn hình trình chiếu.

## Cách triển khai theo từng tính năng

1. Kiểm kê các layout, CSS dùng chung, CSS từng trang và cấu hình chữ trong biểu đồ. Ghi nhận font thực tế, quy tắc ghi đè và nơi dùng từng class trước khi thay đổi.
2. Dùng public/css/design-tokens.css làm nguồn chung cho font, màu, khoảng cách, bo góc và đường viền. Ánh xạ các biến theo vai trò vào token có sẵn. Cho các biến ERPMRO tương ứng tham chiếu nguồn chung khi cùng ý nghĩa.
3. Dùng class chung cho tiêu đề, card, bộ lọc, bảng và nút. Giữ bố cục đặc thù trong từng feature. Chỉ tách file khi có thành phần dùng lại. Xóa quy tắc dư khi đã chuyển hết nơi sử dụng.
4. Chuyển từng feature theo đợt, bắt đầu từ Solar để xác nhận cách áp dụng token. Sau đó rà các feature còn lại theo cùng chuẩn, kiểm tra các trang cùng dùng component trước khi mở rộng. Ghi lại ngoại lệ có lý do như nhãn trên sơ đồ hoặc số lớn trên màn hình trình chiếu.

## Nghiệm thu chung

So sánh trước và sau ở cùng mức zoom, kiểm tra VI/EN, desktop, mobile, sidebar đóng/mở, dữ liệu dài và trạng thái trống. Kiểm tra cả font thực tế, màu, khoảng cách và khả năng đọc. Ghi rõ trang đã kiểm tra và trang còn chờ.

## Ví dụ đối chiếu Solar với Tổng quan ERPMRO

Phần này là ví dụ kỹ thuật cho một feature, không giới hạn phạm vi của quy chuẩn. Các token và class được xác nhận tại đây là tài sản dùng chung; không thêm prefix Solar vào những giá trị mang ý nghĩa chung.

### Đối chiếu mã nguồn

- `public/css/design-tokens.css` hiện có token theo vai trò cho tiêu đề trang/khối, nhãn và giá trị KPI, tiêu đề bảng, cùng màu trung tính. Không giữ các giá trị này trùng lặp trong token riêng của feature.
- `.app-page-title`, `.app-section-title`, `.app-kpi-label`, `.app-kpi-value` và `.app-secondary-text` là class chung ở `public/css/shared/typography.css`. ERPMRO alias trong `public/css/erpmro/tokens.css` tham chiếu lại app tokens.
- Solar đã chuyển tiêu đề, KPI và chú thích sang class chung. Environment, Machine, Camera, Điện, Nước và stylesheet báo cáo chia sẻ cũng đã bắt đầu dùng token chung. Đây chưa phải rà soát toàn bộ selector hay trang.
- Các khai báo đậm còn lại không tự động là lỗi: cần phân loại theo vai trò (nhãn trạng thái, số liệu, tiêu đề, cột bảng) và xác nhận giao diện trước khi đổi. Riêng font được vẽ trong Chart.js/SVG có thể cần cấu hình riêng nhưng vẫn phải lấy font family/cỡ/độ đậm từ nguồn chung khi có thể.

### Việc còn lại cho Luna

1. Tiếp tục kiểm kê và chuyển các feature còn lại theo cùng chuẩn toàn website; ưu tiên sidebar, các popup, trang báo cáo, bảng và typography Chart.js/SVG. Đợt chuyển có thể chia theo feature nhưng không tạo chuẩn riêng cho từng feature.
2. Kiểm tra Computed/Rendered Fonts trên bản đang chạy. Đối chiếu CSS thực sự được tải, thứ tự ghi đè và font Inter thực có. Ghi nhận nguyên nhân nếu một chữ vẫn nặng hơn thiết kế trước khi đổi thêm token.
3. Khi chuyển selector, dùng class/token chung theo vai trò; giữ CSS bố cục và màu dữ liệu riêng. Xóa khai báo trùng sau khi xác nhận không còn nơi dùng, và ghi ngoại lệ trực quan có lý do.
4. Giữ mục tiêu desktop: tiêu đề trang 26px/600; tiêu đề khối 16px/600; nhãn KPI 14px/600; nội dung/control 14px/400; chú thích 12px/400. Giá trị KPI bắt đầu ở 28px/500 rồi đối chiếu độ đọc thực tế. Hạn chế chữ hoa toàn bộ.

### Nghiệm thu

- So sánh /solar và /maintenance ở cùng mức zoom 100%, cùng kích thước cửa sổ. Chụp lại phần đầu trang trước và sau. Tiêu đề và nhãn không lấn át số liệu.
- Kiểm tra VI/EN, desktop và điện thoại 360–390px, cả khi có số tiền dài và khi thiếu dữ liệu. Số, đơn vị và phần tiết kiệm đọc được đầy đủ, không tràn hoặc bị cắt như ảnh 1.
- Nếu chạm CSS chung, đối chiếu thêm /environment, /popup/sol và /maintenance để phát hiện thay đổi ngoài phạm vi.
