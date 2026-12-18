# Rà soát MES, Solar và lỗi cuộn Environment Popup

Ngày 17/12/2026 · Bàn giao cho Luna · Rà soát trên working tree, gồm cả thay đổi MES và Solar chưa commit.

## Phạm vi và bằng chứng

Đối chiếu ba ảnh người dùng với view, CSS, JavaScript, route và model. HTTP GET localhost không có cookie trả 200 cho /mes, 302 về đăng nhập cho /solar và /popup/env. Đã đối chiếu 127 đường dẫn ảnh MES, đủ 127 tệp riêng biệt trên máy dev. Chưa đo DOM sau đăng nhập, FPS hoặc kết quả API với dữ liệu sản xuất. Ảnh 3 từ server nên cần đối chiếu phiên bản asset khi triển khai.

Ưu tiên P1 trước khi phát hành, P2 cho trải nghiệm và bảo trì, P3 cho cải tiến tùy chọn. Các số dòng tính theo phiên bản được rà soát.

## P1 · Environment Popup — khoảng trống sau biểu đồ, ảnh 3

**Ứng viên nguyên nhân mạnh nhất là hộp thoại camera đang chiếm chỗ khi đóng.** Ảnh cho thấy khoảng trống gần hai phần ba màn hình sau hàng biểu đồ. Hai biểu đồ có dữ liệu vẫn gặp hiện tượng này.

- views/environment/popup.hbs:77 đặt #popup-env-live-modal sau thẻ main. aria-hidden không loại phần tử khỏi bố cục.
- public/css/vendor/app.css:3748 chỉ đặt opacity bằng 0 cho .fade:not(.show). Layout chính nạp Bootstrap JS tại views/_layouts/main.hbs:67 nhưng không nạp CSS modal Bootstrap. public/css/custom.css:117 và :195 còn đặt kích thước dialog chung. CSS modal của Weaving tại public/css/features/machine/weaving.css:436 chỉ áp dụng cho Weaving.
- public/css/features/environment/popup.css:291 đặt min-height cho khung live là 68vh, đổi thành 72vh hoặc 55vh theo màn hình. Đây là nguồn chiều cao khớp nhất với ảnh. Nếu Bootstrap ghi display:none sau lần đóng đầu tiên, lỗi có thể chỉ rõ khi vừa tải trang.

**Xác nhận trước khi sửa.** Tải mới /popup/env, chưa mở camera, cuộn tới cuối. Trong DevTools ghi lại kết quả đoạn dưới, tạm đặt display:none cho modal rồi đo lại. Nếu chiều cao trang giảm tương ứng với khoảng dư thì đã xác nhận nguyên nhân.

```js
const modal = document.querySelector('#popup-env-live-modal')
const content = document.querySelector('main.popup-env')
function measurePopup() {
    const root = document.scrollingElement
    return {
        display: getComputedStyle(modal).display,
        position: getComputedStyle(modal).position,
        modalHeight: modal.getBoundingClientRect().height,
        extraScroll: root.scrollHeight - Math.max(root.clientHeight,
            window.scrollY + content.getBoundingClientRect().bottom)
    }
}
console.table(measurePopup())
```

**Hướng xử lý.** Đưa CSS nền của modal, backdrop và cuộn thân dialog vào thành phần dùng chung với Weaving, giới hạn theo trang sử dụng. Modal đóng có display:none, khi mở nằm fixed phủ viewport, tôn trọng vòng đời Bootstrap và lớp nền. Giới hạn các quy tắc kích thước camera cũ trong custom.css vào đúng modal. Nếu vẫn dư, kiểm tra các phần tử sau main, .popup-dashboard tại public/css/popup-dashboard.css:7 và chiều cao wrapper. Tránh khóa cuộn toàn trang hoặc cắt hàng biểu đồ cuối.

**Nghiệm thu.** Đo trước khi mở, sau mở/đóng bằng X và Escape, sau đổi sidebar, xoay màn hình và sau một lượt tự làm mới 30 giây. Khi đóng, modal không chiếm chiều cao, extraScroll gần 0 nếu không có footer. Khi mở, xem được camera, đóng xong cuộn lại bình thường. Kiểm tra cả lúc không có dữ liệu. Dịch đồng thời các thông báo “No data available for this month”, tải và lỗi tại public/js/features/environment/environment-popup-page.js:185,315,333 bằng AppI18n. Ảnh 3 vẫn lẫn tiếng Anh.

## MES · /mes · ảnh 1

### P1 · Chính sách truy cập chưa đồng nhất

views/_layouts/main.hbs:129 chỉ hiện MES cho ADMIN và SYSADMIN. app.js:115 render trực tiếp và GET không có phiên trả 200. app.js:55 còn phục vụ public trước middleware phiên. Cần xác nhận MES có chủ đích công khai hay không. Nếu là tài liệu nội bộ, dùng cùng quyền cho trang và ảnh, đưa slide ra khỏi public và phục vụ qua route có kiểm tra quyền. Chỉ khóa trang vẫn để ảnh ở đường dẫn tĩnh. Nếu công khai, ghi rõ quyết định và thống nhất menu. Giữ URL /mes. Kiểm tra khách, tài khoản ngoài nhóm và tài khoản được cấp quyền trên cả trang lẫn ảnh.

### P2 · Điều hướng, giao diện và hiệu năng

| Bằng chứng trong views/mes/index.hbs | Việc cần làm và tiêu chí đạt |
|---|---|
| Dòng 19–38, 141–145, 632–637. Thanh nhóm sticky có chiều cao thay đổi, thumbnail dùng top 88px cố định, thao tác đổi nhóm luôn cuộn mượt. Ảnh 1 cho thấy menu VI dài phải cuộn ngang. | Giữ một hàng cuộn ngang, đưa nút đang chọn vào vùng nhìn thấy bằng cuộn riêng thanh nhóm. Dùng chiều cao thực của thanh cho cả thumbnail và vị trí đích, chỉ cuộn trang khi cần. Khi đổi ngôn ngữ hoặc zoom, tiêu đề và slide đầu phải nằm dưới thanh. |
| Dòng 197, 234, 643–681. Thumbnail ẩn ở ≤1900 CSS px nhưng JS vẫn tạo ảnh từ cùng URL ảnh gốc. Quy tắc ≤1200 cho panel ẩn không phát huy tác dụng. | Chọn ngưỡng theo chiều rộng nội dung còn lại. Chỉ dựng thumbnail và observer khi panel hiện, xử lý lúc resize qua ngưỡng. Thêm kích thước hoặc aspect-ratio đúng theo ảnh để tránh nhảy khi lazy load. Đo số ảnh thực tải trên điện thoại. |
| Dòng 650–662, 690–715. data-index là chuỗi nên index + 1 có thể thành “01”, “11”. Ảnh chỉ có onclick, khóa cuộn 2 giây và observer đòi thấy 50% ảnh. | Dùng button có tên lấy từ số slide thật, hỗ trợ Tab/Enter, focus rõ. Thay timer bằng theo dõi slide đích. Khi ảnh cao hơn hai lần viewport, vẫn cập nhật slide đang xem theo vùng giữa màn hình. |
| Dòng 280–304, 603–621, 719–750. Tám onclick truyền tiêu đề thừa, listener khác đổi active, hai script và CSS nằm trong view. Nhiều alt lặp “Slide 1”. | Một cấu hình nhóm và slide giữ nguyên thứ tự cùng các đoạn hướng dẫn xen kẽ. Render bằng HBS, một hàm chọn nhóm đồng bộ active, aria-pressed, tiêu đề và panel. Chuyển CSS sang public/css/features/mes/ và JS sang public/js/features/mes/. Bỏ tham số thừa, tránh biến toàn cục và selector chung. |

P3 · Có thể thêm hash nhóm/slide để chia sẻ đường dẫn và hỗ trợ Back. Không cần tạo API cho từng lần bấm. Dùng URL ảnh tuyệt đối từ gốc ứng dụng hoặc route tài liệu để cả /mes và /mes/ tải đúng ảnh.

## Solar · /solar · ảnh 2

Điểm nên giữ gồm router riêng có authenticate/authorize tại routes/solar/index.route.js:28, model và bộ chuyển đổi phản hồi tách riêng, API client theo feature, chart factory và formatter dùng chung tại public/js/features/solar/solar-charts.js:1–6.

### P1 · Tính đúng của dữ liệu

1. **Kết quả cũ có thể ghi đè kỳ mới.** public/js/features/solar/solar-page.js:45–80,120–180,301–333. Đổi nhanh ngày hoặc chu kỳ KPI, các lần tải cập nhật trực tiếp sau await. Dùng số thứ tự độc lập cho KPI, sản lượng và công suất, kiểm tra cả nhánh thành công, lỗi và kết thúc tải. Làm chậm phản hồi A, chọn B rồi trả A sau B. Kết quả và nhãn phải luôn thuộc B.
2. **Sản lượng cũ còn trên màn hình khi lỗi.** Dòng 308–316 chỉ return hoặc ghi console. Dòng 207–215 xóa số nhưng chưa bỏ kpi-wasted-alert của kỳ trước. Xóa trạng thái cũ khi đổi kỳ, hiển thị đang tải, không có dữ liệu hoặc lỗi riêng từng khối. Nút làm mới dòng 32–50 hiện bỏ qua sản lượng. Nếu làm mới cả trang, tải thêm sản lượng với năm/tháng riêng đang chọn. Không tự đổi bộ lọc độc lập.
3. **Lỗi truy vấn có thể bị hiểu là không có dữ liệu.** models/solar/solar.model.js:90,113,135,153,176,199,228,254 bắt lỗi trả null hoặc []. Route không nhận được ngoại lệ để báo 500. Phân biệt truy vấn rỗng và lỗi, giữ hợp đồng cho client dùng chung với /popup/sol. Ảnh 2 có KPI “--” và trục 0–1 trống, chưa đủ suy ra DB lỗi.
4. **Thiếu mẫu có thể thành số 0.** solar-page.js:344–367 dùng Number(null) và Number('') đều bằng 0. Kiểm tra null, chuỗi rỗng và giá trị không hữu hạn trước chuyển kiểu. Rà cả bộ chuyển đổi backend. Giữ 0 thật và để khoảng trống cho mẫu thiếu. Kiểm tra đủ 288 mốc, ngày không có mẫu và ngày chỉ có một phần dữ liệu.
5. **Cần xác nhận nghiệp vụ trước khi đổi phép tính.** models/solar/solar-response.js:181–225 lấy sản lượng trừ evn_export. solar-page.js:182–205 cộng lại để tính tổng, chi phí và tiết kiệm, gán phần xuất cho máy biến áp 123. Xác nhận evn_export đo luồng sang khu khác hay xuất ra lưới, đơn giá 1657.5 và công thức chia 3. Với 100 kWh sản lượng và 20 kWh xuất, giao diện tính tiền trên 100 kWh. Đối chiếu với số công tơ và quy ước nhà máy. Chưa có căn cứ đổi thành 80. Đơn giá đang lặp ở views/solar/index.hbs:59 và JS:9, nên lấy từ một nguồn.

### P2 · Route, UI và mã thừa

- Giữ /solar/api/kpis/{daily,monthly,yearly}, /solar/api/charts/{power,production} và các endpoint generation, latest đang phục vụ client khác. routes/solar/index.route.js:35–192 cần kiểm tra ngày lịch hợp lệ, tháng 1–12, năm và mode daily/monthly. Hiện parseInt hoặc fallback có thể nhận “12abc”, tháng 0 hoặc mode sai. Chỉ mặc định khi thiếu tham số, trả 400 rõ ràng khi sai. Thống nhất ngày Việt Nam giữa todayInVietnam và thời gian máy khách, kiểm tra thời điểm chuyển ngày/tháng.
- Ảnh 2 có hai chú giải cho mỗi biểu đồ. views/solar/index.hbs:141,160 và solar-charts.js:135,206 cùng tạo legend. Giữ một chú giải hỗ trợ bật tắt series, ghi đơn vị và dịch VI/EN. Khi trống, thay lưới 0–1 bằng thông báo. Nhãn ngày KPI ISO khác định dạng ô ngày. Thống nhất cách hiển thị và ghi rõ kỳ riêng của biểu đồ sản lượng.
- Card máy biến áp 4 thiếu màu icon và viền như ảnh. View dòng 73 dùng solar-kpi-ws4, CSS dòng 256–257 định nghĩa solar-kpi-ssr không tìm thấy trong view. Sửa selector hoặc bỏ viền đồng bộ cả năm card. Không dùng màu cảnh báo chỉ để trang trí.
- Dọn style nội tuyến ở views/solar/index.hbs:104–166, chuyển stylesheet lên head có điều kiện, dùng chung filter-controls. Gom ba hàm tải KPI vào một luồng điều phối với tham số theo kỳ. Giữ solar-charts.js và solar-api-client.js, tránh tạo thêm lớp bọc chỉ chuyển tiếp.

## Quy chuẩn chung và kiểm tra trước bàn giao

MES dùng nhiều cỡ riêng ở dòng 58,131,171,219,253. Solar khai báo Inter riêng và nhiều cỡ rem tại public/css/solar.css:13–106,285–319,519. Cả hai chưa đồng bộ hoàn toàn với public/css/design-tokens.css. Dùng font kế thừa, token tiêu đề trang 26px, mục 16px, nội dung và control 14px, menu phụ 13px, mô tả 12px, caption 11px. Giữ số KPI nổi bật và màu series có ý nghĩa. Không đánh giá kích thước thật chỉ từ ảnh đã zoom. Chữ nằm trong slide PNG cần sửa nguồn ảnh nếu muốn thay font.

- Kiểm tra VI/EN, sidebar mở/thu, 360, 390, 768, 1366 và 1920 CSS px, zoom 80%, 100%, 125%, 150%. Không cuộn ngang toàn trang. Chỉ cuộn cục bộ khi cần.
- MES kiểm tra đủ tám nhóm, nhóm cuối, đổi nhóm liên tục, bàn phím, tải ảnh chậm và URL có dấu / cuối. Solar kiểm tra ngày/tháng/năm, lỗi, rỗng, số 0, số lớn và phản hồi đảo thứ tự. Kiểm tra /popup/sol nếu sửa module dùng chung.
- Tách bản sửa popup khỏi MES và Solar. Ghi kết quả đo trước/sau cùng ảnh thực tế. Báo cáo này chưa xác nhận các bản sửa đã chạy trên trình duyệt.
