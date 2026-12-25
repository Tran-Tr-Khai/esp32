# Báo cáo rà soát phần ERPMRO trước khi đưa từ staging lên production

**Ngày rà soát:** 15/12/2026<br>
**Baseline production:** commit `0c438daa` (`0c438daacd4225362ee3ea755a622eb92078205b`)<br>
**Phạm vi:** phần ERPMRO mới đang phát triển ở local/staging, dự kiến đưa vào website production đã có sẵn.
**Thực hiện:** đối chiếu source và rà code; đã chuẩn hóa cấu hình lint/format, format phần ERPMRO và che lỗi nội bộ khỏi response đồng bộ. Bổ sung rà soát và dọn schema vật tư trên staging bằng migration `017`; không kết nối hoặc thay đổi production, không chạy build hay test.

**Cập nhật triển khai PM ngày 25/12/2026:** Plan/work order đã có nguồn JSON mặc định và adapter PostgreSQL có thể bật bằng `ERPMRO_PM_SOURCE=postgres`. Phần này bổ sung cho các nhận định lịch sử bên dưới; không chạy migration hay chuyển JSON lên PostgreSQL.

## Kết luận

Đã xác nhận `HEAD` của workspace hiện tại trùng chính xác với baseline production `0c438daa`. Như vậy, các thay đổi cần review là phần sửa chưa commit và file mới chưa được track trong workspace; production không cần dựng lại từ đầu.

`git diff` hiện ghi nhận 64 file tracked bị sửa/xóa và 113 file mới chưa được track. Có nhiều xóa bỏ ở module Docs, Materials và Planning cũ, cùng thay đổi `app.js` chuyển các route đó sang ERPMRO. Trước khi promotion cần xác nhận danh sách xóa/thay thế khớp đúng phạm vi đã duyệt và giữ nguyên các luồng production cần tiếp tục dùng.

## Các điểm cần đối chiếu trước khi promotion

### 1. Route và chức năng đang được thay thế

- `app.js` đổi `/materials`, `/docs`, `/planning` thành redirect sang ERPMRO; đồng thời gắn route `/maintenance`.
- Các module cũ dưới `controllers/`, `routes/`, `models/`, `services/`, `views/`, `public/` và `sql/` đã bị xóa trong working tree. Cần xác nhận từng chức năng cũ đã được thay thế hoặc chủ đích ngừng dùng trước khi đưa diff lên production.
- Router plan và work order đã được mount. Mặc định chúng đọc fixture JSON và lưu thao tác vào file workflow; có thể chọn adapter PostgreSQL cho riêng hai luồng này bằng biến môi trường. PostgreSQL chưa được bật trên server.

### 2. PostgreSQL và migration ERPMRO

- ERPMRO mới truy vấn schema `erpmro`; đăng nhập/session dùng `auth.accounts` và `auth.sessions`. Database production cần có đúng schema, bảng, dữ liệu nền và quyền của user ứng dụng.
- Các thay đổi SQL lịch sử `001`–`018` đã được gom thành baseline hiện hành `sql/erpmro/schema.sql`. Baseline chỉ dùng để khởi tạo database ERPMRO mới; staging hiện tại không bị chạy lại SQL này và production chưa thay đổi.
- Các migration vật tư `017` và `018` đã được áp dụng trên staging rồi gộp vào baseline: 569 vật tư, 508 dòng Repair Log, 316 dòng vật tư sửa chữa và bảng BOM được giữ lại; ba bảng tồn kho rỗng cùng metadata không dùng đã được bỏ. Production chưa được thay đổi.
- `schema.sql` vẫn là baseline cho thiết bị, vật tư, tài liệu và lịch sử sửa chữa. Sáu bảng PM nằm trong `pm-schema.sql`; schema baseline không tự tạo các bảng này.
- `utils/postgres.js` lấy URL từ `POSTGRES_DATABASE_URL` hoặc `DATABASE_URL`. Nếu thiếu, `pg` dùng cấu hình mặc định của môi trường thay vì báo thiếu biến ngay khi khởi động.
- App mở cổng mà chưa kiểm tra readiness của PostgreSQL; chưa thấy endpoint health/readiness để xác nhận ERPMRO phục vụ request được sau promotion.
- Chưa kết nối production DB trong lần rà soát. Cần đối chiếu schema/version bằng quyền chỉ đọc trước khi lập kế hoạch migration.

### 3. File ảnh/tài liệu và vùng lưu bền vững

- ERPMRO documents and images share `ERPMRO_DATA_DIR`: `documents/`, `images/machines/`, `images/parts/`, `images/repairs/`, and `images/work-orders/`. `var/erpmro/` retains local JSON/source snapshots.
- Documents and all ERPMRO image files share `ERPMRO_DATA_DIR` (default `../erpmro-data` beside the project), with `documents/` and `images/` subdirectories. Mount this root on persistent storage and back it up with PostgreSQL.
- Cần đối chiếu các đường dẫn này với storage hiện tại của production. Nếu production đã có volume/thư mục bền vững, cấu hình ERPMRO phải trỏ đúng nơi đó và giữ nguyên file mà database đang tham chiếu. Nếu chưa, thay release/container có thể làm mất file.
- `.dockerignore` now excludes `var/erpmro/`; the shared data root is outside the Docker build context. Mount it into the running container at the configured path.
- Database giữ metadata và khóa file tương đối. Backup/restore phải phối hợp PostgreSQL và vùng lưu file.

### 4. Nguồn plan/work order

- `ERPMRO_PM_SOURCE` chọn nguồn cho Plan và Work Order; mặc định là `json`. Ở chế độ demo, `plan-store.js` và `work-order-store.js` giữ thao tác trong các file workflow JSON và dùng fixture được cấu hình qua `ERPMRO_WORKFLOW_FIXTURE_FILE` hoặc `ERPMRO_WORKFLOW_DATA_DIR`.
- Chế độ `postgres` đọc/ghi sáu bảng PM trong `erpmro`, còn catalog máy và phụ tùng vẫn lấy từ PostgreSQL hiện có. Ứng dụng không tự chuyển dữ liệu JSON sang database.
- Database mới cần chạy `pm-schema.sql` sau `schema.sql`. Database đã có bộ bảng PM trước đó cần `pm-workflow-schema-update.sql` để đồng bộ cột unit của checklist và giới hạn độ dài tên plan.
- Giữ file JSON cho đến khi đã nhập dữ liệu cần giữ bằng quy trình riêng, kiểm tra PostgreSQL và sao lưu xong. Không đưa JSON staging lên ghi đè dữ liệu production. Chế độ JSON ghi file nên chỉ chạy với một app instance.

### 5. Docker — chỉ áp dụng nếu production dùng Dockerfile này

- Đã bỏ dấu cách sau ký tự nối dòng `\` trong Dockerfile và đặt `ENV PORT=3001` để khớp `EXPOSE 3001`; cấu hình `PORT` do môi trường triển khai cấp vẫn có thể ghi đè giá trị mặc định này.
- Image chạy bằng user `node`. Thư mục file gắn volume phải tồn tại và có quyền ghi phù hợp.
- Chưa thấy Compose hoặc hướng dẫn volume trong workspace. Điều này chưa nói lên production đang thiếu volume; cần đối chiếu cấu hình deploy đang chạy.

### 6. Session, proxy và các phụ thuộc ngoài

- Production cần `SESSION_SECRET` (`middlewares/middleware.js:10–14`).
- Cookie chỉ bật `secure` khi `SESSION_COOKIE_SECURE=true`; `trust proxy` bật khi `TRUST_PROXY=true` (`middlewares/middleware.js:42`, `app.js:65`). Cần giữ cấu hình phù hợp với TLS/reverse proxy production.
- Nếu tiếp tục đồng bộ Google Sheets từ giao diện, server cần outbound network tới Google.

## Rà soát logic và chất lượng code

### Điểm đã có nền tảng tốt

- `app.js` vẫn giữ nguyên các route và WebSocket chính nhận/hiển thị dữ liệu IoT; phần thay đổi tập trung vào chuyển các route nghiệp vụ bảo trì sang `/maintenance`. Backend IoT ở `D:\pj\server` không nằm trong diff này.
- ERPMRO đã tách câu lệnh SQL trong `models/erpmro`, route HTTP trong `routes/erpmro`, và xử lý nghiệp vụ trong `services/erpmro`.
- Cấu hình ID/GID Google Sheets được gom vào một module; tải CSV dùng parser chung, timeout và giới hạn kích thước. Luồng đồng bộ có bước preview, gửi fingerprint và đọc lại fingerprint trước khi ghi; các model ghi theo transaction/upsert.
- `npm run check` chạy ESLint toàn bộ app và Prettier toàn bộ các pattern đã cấu hình, đều đạt. Đã kiểm tra `Date` object trong dữ liệu lịch sử và bước dựng chi tiết máy hiển thị được ngày/giờ. Không chạy build hay test suite.

### Việc cần chỉnh hoặc quyết định trước promotion

- Lệnh lint chuẩn hiện đã quét `services/` và `scripts/`; các thư mục này được bao phủ trong lượt ESLint đạt.
- Cấu hình Prettier gộp plugin Handlebars vào `prettier.config.js`. Đã format 20 file cũ mà phiên bản Prettier hiện tại báo lệch; lệnh `npm run check` hiện đạt.
- API preview/sync máy và vật tư hiện trả thông báo chung cho lỗi kỹ thuật 502 và ghi chi tiết ở server log, thay vì gửi `error.message` nội bộ về browser.
- Nút đồng bộ máy/vật tư đọc dữ liệu bảng; tải ảnh máy/vật tư đang nằm trong các script riêng, không thuộc cùng luồng preview/sync HTTP. Cần xác nhận đây là chủ ý trước khi gọi thao tác nút là đồng bộ đầy đủ cả ảnh.
- Script nhập catalog/lịch sử Repair Log vẫn khóa đích `localhost:5433/iot_platform` và chỉ nạp dữ liệu sau khi xác nhận schema hiện hành; chúng không tự tạo hay đổi bảng. Các script chuyển tài liệu legacy đã hoàn tất và được dọn.
- Baseline `sql/erpmro/schema.sql` chỉ dành cho database mới, không chạy trên staging hoặc production đã có dữ liệu. Production chưa được kết nối hay thay đổi.

## Quy trình đề xuất

1. Duyệt danh sách file bị xóa/thay thế trong diff, nhất là route Docs/Materials/Planning và các luồng plan/work order.
2. Đối chiếu cấu hình app đang chạy trên production: cách khởi động, `PORT`, proxy, biến môi trường, đường dẫn media/document và phiên bản Node. Không suy luận cách chạy từ Dockerfile nếu production dùng PM2 hoặc cơ chế khác.
3. Xác định database production sẽ nhận baseline mới hay được khôi phục từ bản sao staging đã được kiểm tra; lập backup/rollback riêng trước mọi thao tác. Chưa chạy SQL lên production.
4. Chốt release gồm đúng diff đã duyệt, cấu hình storage tương thích và dữ liệu workflow cần giữ; loại trừ file local/staging.
5. Sau khi đối chiếu xong mới chuẩn bị các mục còn lại như timeout/startup DB check và quy trình promotion. Chưa deploy.

## Giới hạn

Baseline production được xác nhận là commit `0c438daa` và trùng `HEAD` workspace. Chưa kiểm tra cấu hình runtime hoặc dữ liệu trên server/production DB, chưa chạy build hay test. Các mục liên quan tới storage, migration và proxy là checklist đối chiếu; không phải kết luận production hiện tại bị lỗi.

Phần adapter PostgreSQL PM đã được viết nhưng chưa được chạy với database và chưa bật trên server. Chưa có công cụ migration dữ liệu từ fixture/plans/work-orders JSON, chưa xác nhận dữ liệu PM thực tế có thể giữ đúng khi chuyển nguồn; cần hoàn thành các việc này trước khi đổi `ERPMRO_PM_SOURCE` trên môi trường có dữ liệu.
