(function () {
    'use strict';

    const STORAGE_KEY = 'pns-language';
    const LEGACY_STORAGE_KEY = 'lang';
    const DEFAULT_LANGUAGE = 'en';
    const SUPPORTED_LANGUAGES = new Set(['en', 'vi']);
    const sourceText = new WeakMap();
    const sourceAttributes = new WeakMap();
    const managedTextNodes = new WeakSet();

    // Keep each domain in its own map. The source key is the authored English text,
    // so new labels can be added beside the screen that uses them.
    const viSharedTranslations = {
        'Language selection': 'Chọn ngôn ngữ',
        Language: 'Ngôn ngữ',
        'Log in': 'Đăng nhập',
        'Log out': 'Đăng xuất',
        Profile: 'Hồ sơ',
        'Profile Details': 'Thông tin hồ sơ',
        Username: 'Tên đăng nhập',
        Password: 'Mật khẩu',
        'Enter your username': 'Nhập tên đăng nhập',
        'Enter your password': 'Nhập mật khẩu',
        'Sign in': 'Đăng nhập',
        'Collapse navigation': 'Thu gọn điều hướng',
        'Expand navigation': 'Mở rộng điều hướng',
        'Open navigation': 'Mở điều hướng',
        'Close navigation': 'Đóng điều hướng',
        'Go to page': 'Đến trang',
    };

    const viNavigationTranslations = {
        Environment: 'Môi trường',
        Machine: 'Máy móc',
        Weaving: 'Dệt',
        Tenter: 'Máy định hình',
        'MES PNS': 'MES PNS',
        'Solar Dashboard': 'Báo cáo năng lượng mặt trời',
        'Electric System': 'Hệ thống điện',
        'Water System': 'Hệ thống nước',
        'Equipment Maintenance': 'Bảo trì thiết bị',
        'Water Supply Diagram': 'Sơ đồ cấp nước',
        'Alarm 2100': 'Cảnh báo 2100',
        'Alarm 2700': 'Cảnh báo 2700',
        'Machine Spare Part': 'Phụ tùng máy móc',
        Management: 'Quản lý',
        'Energy KPI': 'KPI năng lượng',
        'Maintenance Plan': 'Kế hoạch bảo trì',
        'Machine Repair': 'Sửa chữa máy',
        'Maintenance BOM': 'BOM bảo trì',
        Ebook: 'Tài liệu',
        Camera: 'Camera',
        Factory: 'Nhà máy',
        'Workshop 1': 'Xưởng 1',
        'Workshop 2': 'Xưởng 2',
        'Workshop 3': 'Xưởng 3',
        'Workshop 4': 'Xưởng 4',
        'Pop Up': 'Trình chiếu',
        'Factory Environment': 'Môi trường nhà máy',
        'Solar Generation': 'Sản lượng điện mặt trời',
        'Electricity Consumption': 'Tiêu thụ điện',
        'Electricity Usage Status': 'Tình trạng sử dụng điện',
        'Electricity Distribution': 'Phân phối điện',
        'Electric Diagram': 'Sơ đồ điện',
        'Electricity Distribution Diagram': 'Sơ đồ phân phối điện',
        Today: 'Hôm nay',
        'Unable to load electricity data': 'Không thể tải dữ liệu điện',
        'Summary Cards': 'Thẻ tổng quan',
        'Cost Distribution': 'Phân bổ chi phí',
        'Top 4 Highest': 'Top 4 cao nhất',
        'Top 4 Lowest': 'Top 4 thấp nhất',
        'All locations in current month': 'Tất cả vị trí trong tháng hiện tại',
        'Share by location': 'Tỷ trọng theo vị trí',
        'Today ranking': 'Xếp hạng hôm nay',
        'No ranking data available': 'Không có dữ liệu xếp hạng',
        'No location data available': 'Không có dữ liệu vị trí',
        'Failed to load report data': 'Không thể tải dữ liệu báo cáo',
        Notes: 'Ghi chú',
        'Hide popup controls': 'Ẩn điều khiển trình chiếu',
        'Start automatic Pop Up rotation': 'Bắt đầu tự chuyển trang trình chiếu',
        'Popup rotation interval in seconds': 'Chu kỳ chuyển trang trình chiếu (giây)',
    };

    const viSolarTranslations = {
        'Unable to load solar data': 'Không thể tải dữ liệu điện mặt trời',
        'Solar Energy Dashboard': 'Báo cáo năng lượng mặt trời',
        'Open ERIS Portal': 'Mở cổng ERIS',
        'ERIS Portal': 'Cổng ERIS',
        KPIs: 'Các chỉ số KPI',
        Day: 'Ngày',
        Month: 'Tháng',
        Year: 'Năm',
        'Solar Used': 'Điện mặt trời đã dùng',
        'used across all workshops': 'đã dùng tại tất cả xưởng',
        Payment: 'Chi phí',
        'Cost Savings': 'Tiết kiệm chi phí',
        'vs. buying from EVN grid': 'so với mua từ lưới EVN',
        'Transformer 4': 'Máy biến áp 4',
        'solar consumed in WS4': 'điện mặt trời dùng tại xưởng 4',
        'Transformer 123': 'Máy biến áp 123',
        'solar distributed to other buildings': 'điện mặt trời phân phối đến các khu khác',
        'Equivalent to -- VND saved': 'Tương đương tiết kiệm -- VND',
        'Equivalent to': 'Tương đương',
        saved: 'tiết kiệm',
        'Solar Production': 'Sản lượng điện mặt trời',
        Power: 'Công suất',
        total: 'Tổng',
        solar: 'Điện mặt trời',
        evn: 'EVN',
        January: 'Tháng Một',
        February: 'Tháng Hai',
        March: 'Tháng Ba',
        April: 'Tháng Tư',
        May: 'Tháng Năm',
        June: 'Tháng Sáu',
        July: 'Tháng Bảy',
        August: 'Tháng Tám',
        September: 'Tháng Chín',
        October: 'Tháng Mười',
        November: 'Tháng Mười Một',
        December: 'Tháng Mười Hai',
        Jan: 'Thg 1',
        Feb: 'Thg 2',
        Mar: 'Thg 3',
        Apr: 'Thg 4',
        Jun: 'Thg 6',
        Jul: 'Thg 7',
        Aug: 'Thg 8',
        Sep: 'Thg 9',
        Oct: 'Thg 10',
        Nov: 'Thg 11',
        Dec: 'Thg 12',
        Total: 'Tổng',
    };

    const viElectricityTranslations = {
        'Power Distribution Monitoring': 'Giám sát phân phối điện',
        'Factory power distribution status': 'Trạng thái phân phối điện nhà máy',
        'Power Distribution Diagram': 'Sơ đồ phân phối điện',
        'Electrical Parameters Trend': 'Xu hướng thông số điện',
        'EVN Dashboard': 'Bảng điều khiển EVN',
        Params: 'Thông số',
        'Select Params': 'Chọn thông số',
        'Select parameters': 'Chọn thông số',
        'Select location first': 'Chọn vị trí trước',
        'Select Device': 'Chọn thiết bị',
        'Error loading': 'Lỗi tải dữ liệu',
        'N/A': 'Không áp dụng',
        'Loading...': 'Đang tải...',
        '-- Loading... --': '-- Đang tải... --',
        '-- Select --': '-- Chọn --',
        'Date:': 'Ngày:',
        'Zero line': 'Đường zero',
        Minus: 'Âm',
        'params selected': 'thông số đã chọn',
        'View Chart': 'Xem biểu đồ',
        'Except Date': 'Ngày loại trừ',
        Close: 'Đóng',
        'Total:': 'Tổng:',
        'Rush:': 'Cao điểm:',
        'Off:': 'Thấp điểm:',
        'Electricity Monitoring': 'Giám sát điện năng',
        'Reports & Data': 'Báo cáo và dữ liệu',
        Operational: 'Vận hành',
        Report: 'Báo cáo',
        'Cost Analytics': 'Phân tích chi phí',
        'Generation (kWh)': 'Sản lượng (kWh)',
        Generation: 'Sản lượng',
        'Energy (kWh)': 'Năng lượng (kWh)',
        'Power (kW)': 'Công suất (kW)',
        'Cost (VND)': 'Chi phí (VND)',
        'Day of Month': 'Ngày trong tháng',
        'Environment Values': 'Chỉ số môi trường',
        'Temperature (C)': 'Nhiệt độ (°C)',
        'Temperature (°C)': 'Nhiệt độ (°C)',
        'Humidity (%)': 'Độ ẩm (%)',
        'Sound (dB)': 'Âm thanh (dB)',
        'Light (Lux)': 'Ánh sáng (Lux)',
        'Transformer 4 (kWh)': 'Máy biến áp 4 (kWh)',
        'Transformer 123 (kWh)': 'Máy biến áp 123 (kWh)',
        'Daily generation (kWh)': 'Sản lượng theo ngày (kWh)',
        'Monthly Generation': 'Sản lượng theo tháng',
        'Estimated EVN': 'EVN ước tính',
        'EVN web total': 'Tổng EVN trên web',
        'EVN + Solar': 'EVN + Điện mặt trời',
        Solar: 'Điện mặt trời',
        EVN: 'EVN',
        'Electric Station 1': 'Trạm điện 1',
        'Electric Station 2': 'Trạm điện 2',
        'Electric station 1': 'Trạm điện 1',
        'Electric station 2': 'Trạm điện 2',
        Circulation: 'Nước tuần hoàn',
        Boiler: 'Lò hơi',
        boiler: 'Lò hơi',
        'Dirty Water': 'Nước thải',
        'dirty water': 'Nước thải',
        Domitory: 'Ký túc xá',
        Meter: 'Công tơ',
        Other: 'Khác',
        Average: 'Trung bình',
        Yesterday: 'Hôm qua',
        Normal: 'Bình thường',
        'Off-Peak': 'Thấp điểm',
        'Off-peak': 'Thấp điểm',
        'Rush Hour': 'Cao điểm',
        Peak: 'Cao điểm',
        'Hour of Day': 'Giờ trong ngày',
        'Last Year': 'Năm trước',
        'Current Year': 'Năm nay',
        'Top 4 Highest': 'Top 4 cao nhất',
        'Top 4 Lowest': 'Top 4 thấp nhất',
    };

    const viMachineTranslations = {
        'Weaving for Workshop 2': 'Dệt tại xưởng 2',
        'Real-time production status and performance': 'Trạng thái và hiệu suất sản xuất theo thời gian thực',
        Running: 'Đang chạy',
        Stopped: 'Đã dừng',
        Changeover: 'Chuyển trạng thái',
        ChangeOver: 'Chuyển trạng thái',
        'Change Over': 'Chuyển trạng thái',
        Disconnected: 'Mất kết nối',
        'Start Date': 'Ngày bắt đầu',
        'End Date': 'Ngày kết thúc',
        Search: 'Tìm kiếm',
        Reset: 'Đặt lại',
        "View today's data.": 'Xem dữ liệu hôm nay.',
        'Machine Running': 'Máy đang vận hành',
        'Machines Calculated:': 'Số máy được tính:',
        'Performance running:': 'Hiệu suất vận hành:',
        'Stopped Now:': 'Đang dừng:',
        'Changeover Now:': 'Đang chuyển trạng thái:',
        'View Details Report': 'Xem báo cáo chi tiết',
        'Weaving Machine Dashboard': 'Bảng điều khiển máy dệt',
        'Machine Number': 'Số máy',
        'Machine No': 'Mã máy',
        'Machine ID': 'Mã máy',
        'Total Percent': 'Tỷ lệ tổng',
        'Percent Running': 'Tỷ lệ chạy',
        'Hours Running': 'Giờ chạy',
        'Hours Stopped': 'Giờ dừng',
        'Status Legend:': 'Chú giải trạng thái:',
        'Working Timeline': 'Dòng thời gian hoạt động',
        'Working in month': 'Hoạt động theo tháng',
        'Select Month': 'Chọn tháng',
        Sun: 'CN',
        Mon: 'Th 2',
        Tue: 'Th 3',
        Wed: 'Th 4',
        Thu: 'Th 5',
        Fri: 'Th 6',
        Sat: 'Th 7',
        'Running Performance Details': 'Chi tiết hiệu suất vận hành',
        'From:': 'Từ:',
        'To:': 'Đến:',
        'Excluded:': 'Loại trừ:',
        'Machine Count': 'Số lượng máy',
        'Running %': 'Tỷ lệ chạy',
        'Running (hrs)': 'Chạy (giờ)',
        'Stopped (hrs)': 'Dừng (giờ)',
        'Changeover (hrs)': 'Chuyển trạng thái (giờ)',
        'Low Perf. Count (<80%)': 'Số máy hiệu suất thấp (<80%)',
        'Machine List': 'Danh sách máy',
        'Low Performing Machines (< 80%):': 'Máy có hiệu suất thấp (< 80%):',
        Machines: 'Máy',
        machines: 'máy',
        hours: 'giờ',
        None: 'Không có',
        Line: 'Dây chuyền',
        Unassigned: 'Chưa phân tuyến',
        'Duration:': 'Thời lượng:',
        'Failed to load running data.': 'Không thể tải dữ liệu vận hành.',
        'Machine ID invalid!': 'Mã máy không hợp lệ!',
        'Please select both the start date and the end date.':
            'Vui lòng chọn cả ngày bắt đầu và ngày kết thúc.',
        'Select a valid date range to view the timeline.':
            'Vui lòng chọn khoảng ngày hợp lệ để xem dòng thời gian.',
        'No data available for the selected range.': 'Không có dữ liệu cho khoảng thời gian đã chọn.',
        'Failed to load monthly performance.': 'Không thể tải hiệu suất theo tháng.',
        'Data unavailable': 'Không có dữ liệu.',
        'Loading...': 'Đang tải...',
        'Shows the operating rate and the current statuses of 252 monitored machines.':
            'Hiển thị tỷ lệ vận hành và trạng thái hiện tại của 252 máy đang được theo dõi.',
        'Counts low-performing machines. For past dates: machines below 80% efficiency. For today: machines running 10% below the workshop\'s real-time average.':
            'Đếm máy có hiệu suất thấp. Với ngày trước đó: máy dưới 80% hiệu suất. Với hôm nay: máy chạy thấp hơn 10% so với mức trung bình thời gian thực của xưởng.',
        Speed: 'Tốc độ',
        'Counter A': 'Bộ đếm A',
        'Counter B': 'Bộ đếm B',
        'Counter Total': 'Tổng bộ đếm',
        Inlet: 'Đầu vào',
        'Middle #1': 'Giữa #1',
        'Middle #2': 'Giữa #2',
        Stenter: 'Máy định hình',
        Outlet: 'Đầu ra',
        'Volume (m³)': 'Lưu lượng (m³)',
    };

    const viElectricityReportTranslations = {
        'No daily data available for the selected month':
            'Không có dữ liệu theo ngày cho tháng đã chọn',
        'No monthly data available for the selected year':
            'Không có dữ liệu theo tháng cho năm đã chọn',
        'No consumption trend data available': 'Không có dữ liệu xu hướng tiêu thụ',
        'No ranking data available': 'Không có dữ liệu xếp hạng',
        'No location data available': 'Không có dữ liệu vị trí',
        'No sub-location data available': 'Không có dữ liệu khu vực con',
        'No consumption data available': 'Không có dữ liệu tiêu thụ',
        Actual: 'Thực tế',
        'Actual meter': 'Công tơ thực tế',
        Estimated: 'Ước tính',
        'Estimated from nearby meter readings': 'Ước tính từ các lần đọc công tơ gần nhất',
        'Consumption data quality': 'Chất lượng dữ liệu tiêu thụ',
        'Includes estimates': 'Có dữ liệu ước tính',
        'Meter readings': 'Công tơ',
        'Estimate details': 'Chi tiết ước tính',
        'Longest gap between meter readings': 'Khoảng cách dài nhất giữa hai lần đo của công tơ',
        'Each interval is 15 minutes for one meter.': 'Mỗi khoảng là 15 phút của một công tơ.',
        Missing: 'Thiếu dữ liệu',
        interval: 'khoảng',
        intervals: 'khoảng',
        'Power Total (kW)': 'Tổng công suất (kW)',
        'Current Avg (A)': 'Dòng điện trung bình (A)',
        'Voltage LN Avg (V)': 'Điện áp LN trung bình (V)',
        'Power Factor': 'Hệ số công suất',
        'Energy Off-Peak': 'Điện năng thấp điểm',
        'Energy Normal': 'Điện năng bình thường',
        'Energy Peak': 'Điện năng cao điểm',
        'Cost analytics controls': 'Điều khiển phân tích chi phí',
        Unit: 'Đơn vị',
        'Cost Distribution': 'Phân bổ chi phí',
        'Daily view': 'Theo ngày',
        'Cost analytics insights': 'Thông tin phân tích chi phí',
        'Electricity report sections': 'Các mục báo cáo điện',
        Data: 'Dữ liệu',
        'Loading location data...': 'Đang tải dữ liệu vị trí...',
        Distribution: 'Phân bổ',
        'Share by location': 'Tỷ trọng theo vị trí',
        Consumption: 'Tiêu thụ',
        'Consumption trend mode': 'Chế độ xu hướng tiêu thụ',
        'IoT Meters': 'Đồng hồ IoT',
        'EVN Meter': 'Đồng hồ EVN',
        'Date From': 'Từ ngày',
        'Date To': 'Đến ngày',
        'Time From': 'Từ giờ',
        'Time To': 'Đến giờ',
        Location: 'Vị trí',
        Name: 'Tên',
        'All Locations': 'Tất cả vị trí',
        'All Names': 'Tất cả tên',
        'Apply Filter': 'Áp dụng bộ lọc',
        'Export Excel': 'Xuất Excel',
        'No data available for this month': 'Không có dữ liệu trong tháng này',
        'Unable to load chart data': 'Không thể tải dữ liệu biểu đồ',
        'Chart is unavailable': 'Không thể hiển thị biểu đồ',
        'Loading chart data...': 'Đang tải biểu đồ...',
        'Loading data...': 'Đang tải dữ liệu...',
        'No data to export': 'Không có dữ liệu để xuất',
        'No EVN data to export': 'Không có dữ liệu EVN để xuất',
        'No data found for selected filters': 'Không tìm thấy dữ liệu với bộ lọc đã chọn',
        'No EVN data found for selected filters': 'Không tìm thấy dữ liệu EVN với bộ lọc đã chọn',
        'Failed to load table data': 'Không thể tải dữ liệu bảng',
        'Failed to load EVN data': 'Không thể tải dữ liệu EVN',
        'Failed to load trend data': 'Không thể tải dữ liệu xu hướng',
        'Incomplete electricity data for the selected period': 'Thiếu dữ liệu từ một trạm điện trong kỳ đã chọn',
        'No electricity data available for this month': 'Không có dữ liệu điện trong tháng này',
        'Incomplete data in': 'Thiếu dữ liệu trong',
        'Failed to load data in': 'Không tải được dữ liệu trong',
        'Failed to load location data': 'Không thể tải dữ liệu vị trí',
        'Failed to export': 'Không thể xuất dữ liệu',
        'Failed to export Excel': 'Không thể xuất Excel',
        'Power Meter Data': 'Dữ liệu công tơ điện',
        'EVN Meter Data': 'Dữ liệu công tơ EVN',
        'Energy kWh': 'Năng lượng kWh',
        Timestamp: 'Thời gian',
        Prev: 'Trước',
        Next: 'Sau',
        Page: 'Trang',
        of: 'trên',
        rows: 'dòng',
        'Electricity Insight': 'Thông tin điện năng',
        'Hourly vs Yesterday, Daily Breakdown, Monthly History':
            'Theo giờ so với hôm qua, theo ngày và lịch sử theo tháng',
        'Close detail dashboard': 'Đóng bảng thông tin chi tiết',
        'Power Distribution Diagram': 'Sơ đồ phân phối điện',
    };

    const viWaterTranslations = {
        'Water Distribution Monitoring': 'Giám sát phân phối nước',
        'Water Alarm Monitoring': 'Giám sát cảnh báo nước',
        'Water Alarm': 'Cảnh báo nước',
        'Water Consumption Report': 'Báo cáo tiêu thụ nước',
        'Report & Analytics': 'Báo cáo và phân tích',
        'Reports and analytics': 'Báo cáo và phân tích',
        KPI: 'KPI',
        Loading: 'Đang tải',
        'Loading…': 'Đang tải…',
        'Water Parameters Trend': 'Xu hướng thông số nước',
        'Monthly water usage': 'Lượng nước sử dụng hằng tháng',
        'All Locations': 'Tất cả vị trí',
        Day: 'Ngày',
        Month: 'Tháng',
        Daily: 'Theo ngày',
        Monthly: 'Theo tháng',
        Date: 'Ngày',
        'Volume (m³)': 'Lưu lượng (m³)',
        'No data available': 'Không có dữ liệu',
        'No data available for selected period': 'Không có dữ liệu cho kỳ đã chọn',
        'Failed to load data': 'Không thể tải dữ liệu',
        'Real-time float sensor monitoring': 'Giám sát cảm biến phao theo thời gian thực',
        'CONNECTING...': 'ĐANG KẾT NỐI...',
        'NO DATA': 'KHÔNG CÓ DỮ LIỆU',
        ERROR: 'LỖI',
        DISCONNECTED: 'ĐÃ NGẮT KẾT NỐI',
        OFFLINE: 'NGOẠI TUYẾN',
        LIVE: 'TRỰC TUYẾN',
        'SENSOR FAULT': 'LỖI CẢM BIẾN',
        OVERFLOW: 'TRÀN BỂ',
        HIGH: 'CAO',
        MID: 'GIỮA',
        LOW: 'THẤP',
        EMPTY: 'RỖNG',
        FULL: 'ĐẦY',
        FAULT: 'LỖI',
        ON: 'BẬT',
        OFF: 'TẮT',
        'No history records found.': 'Không tìm thấy bản ghi lịch sử.',
        'Pump sump': 'Hố bơm',
        'Emergency pond': 'Hồ sự cố',
        'Updated:': 'Cập nhật:',
        'ONLINE since': 'TRỰC TUYẾN từ',
        'OFFLINE as of': 'NGOẠI TUYẾN từ',
        'Daily water usage': 'Lượng nước sử dụng hằng ngày',
        'View Chart': 'Xem biểu đồ',
        Param: 'Thông số',
        'Select Param': 'Chọn thông số',
        'From Date': 'Từ ngày',
        'To Date': 'Đến ngày',
        'Except Date': 'Loại trừ ngày',
        'Water Distribution Diagram': 'Sơ đồ phân phối nước',
        'Water locations legend': 'Chú giải các vị trí nước',
        CONNECTING: 'ĐANG KẾT NỐI',
        'Water System Schematic': 'Sơ đồ hệ thống nước',
        'Float Level Status Log': 'Nhật ký trạng thái mức phao',
        'Ho Thu - HIGH': 'Hồ Thu - CAO',
        'Ho Thu - MID': 'Hồ Thu - GIỮA',
        'Ho Thu - LOW': 'Hồ Thu - THẤP',
        'Ho Su Co - HIGH': 'Hồ Sự Cố - CAO',
        'Ho Su Co - MID': 'Hồ Sự Cố - GIỮA',
        'Ho Su Co - LOW': 'Hồ Sự Cố - THẤP',
        'Boiler Distribution Monitoring': 'Giám sát phân phối lò hơi',
        'Zoom Out (-)': 'Thu nhỏ (-)',
        'Zoom In (+)': 'Phóng to (+)',
        'Reset Zoom (0)': 'Đặt lại thu phóng (0)',
        'Fit to Screen': 'Vừa màn hình',
        'Live Camera': 'Camera trực tiếp',
        'Camera Stream': 'Luồng camera',
        Close: 'Đóng',
    };

    const viTenterTranslations = {
        'Tenter industrial monitoring console': 'Bảng giám sát máy định hình',
        'Waiting for realtime data...': 'Đang chờ dữ liệu thời gian thực...',
        'Tenter 3D viewer': 'Trình xem 3D máy định hình',
        'DIGITAL MODEL': 'MÔ HÌNH SỐ',
        'TENTER MACHINE · 3D VIEW': 'MÁY ĐỊNH HÌNH · CHẾ ĐỘ XEM 3D',
        'Close 3D viewer': 'Đóng trình xem 3D',
        'Loading model…': 'Đang tải mô hình…',
        'Drag to rotate · Scroll to zoom': 'Kéo để xoay · Cuộn để thu phóng',
        'Reset view': 'Đặt lại góc xem',
        'Loading 3D model…': 'Đang tải mô hình 3D…',
        'Unable to load the 3D model.': 'Không thể tải mô hình 3D.',
        Connected: 'Đã kết nối',
        Warning: 'Cảnh báo',
        Fault: 'Lỗi',
        Set: 'Đặt',
        'Width profile': 'Biên dạng khổ vải',
        'Collecting readings…': 'Đang thu thập dữ liệu…',
        'readings': 'mẫu đo',
        Recent: 'Gần đây',
        min: 'phút',
        seconds: 'giây',
        'Tenter layout · Schematic reference': 'Sơ đồ máy định hình · Tham chiếu sơ đồ',
        'View 3D': 'Xem 3D',
        'Illustrative tenter machine': 'Hình minh họa máy định hình',
        'Heating chambers': 'Buồng gia nhiệt',
        'No chamber zone data available.': 'Không có dữ liệu vùng buồng.',
        'Select a machine to monitor.': 'Chọn máy để theo dõi.',
        'Process · PV / SV': 'Quy trình · PV / SV',
        'Air extraction · SV': 'Hút/xả khí · SV',
        Parameter: 'Thông số',
    };

    const viDocumentsAndNotesTranslations = {
        'Maintenance BOM Documents': 'Tài liệu BOM bảo trì',
        'Open in Drive': 'Mở trong Drive',
        'Loading files from Google Drive...': 'Đang tải tệp từ Google Drive...',
        'Search files by name...': 'Tìm tệp theo tên...',
        Icon: 'Biểu tượng',
        'File Name': 'Tên tệp',
        Size: 'Kích thước',
        Modified: 'Cập nhật',
        Actions: 'Thao tác',
        'No files found': 'Không tìm thấy tệp',
        'File Preview': 'Xem trước tệp',
        'Loading preview...': 'Đang tải bản xem trước...',
        'This file type cannot be previewed. Please download it instead.':
            'Không thể xem trước loại tệp này. Vui lòng tải tệp xuống.',
        Download: 'Tải xuống',
        'Open Folder': 'Mở thư mục',
        Preview: 'Xem trước',
        'Open in Google Drive': 'Mở trong Google Drive',
        'Download extension': 'Tải tiện ích mở rộng',
        'How to install the extension': 'Cách cài tiện ích mở rộng',
        'Note tools': 'Công cụ ghi chú',
        'Note content': 'Nội dung ghi chú',
        'Paste content from ChatGPT here...': 'Dán nội dung từ ChatGPT vào đây...',
        'Note history': 'Lịch sử ghi chú',
        'Recent notes': 'Ghi chú gần đây',
        'New note': 'Ghi chú mới',
    };

    const viEnvironmentTranslations = {
        'Loading weather...': 'Đang tải thời tiết...',
        'Factory Status': 'Trạng thái nhà máy',
        Online: 'Trực tuyến',
        Offline: 'Ngoại tuyến',
        Temperature: 'Nhiệt độ',
        Humidity: 'Độ ẩm',
        Sound: 'Âm thanh',
        Light: 'Ánh sáng',
        'No data available': 'Không có dữ liệu',
        'Environment Trend': 'Xu hướng môi trường',
        'Environment Data': 'Dữ liệu môi trường',
        All: 'Tất cả',
        Date: 'Ngày',
        Filter: 'Lọc',
        'Export to Excel': 'Xuất Excel',
        Time: 'Thời gian',
        'Google Sheet': 'Google Sheet',
    };

    const viMaterialsTranslations = {
        Materials: 'Vật tư',
        Inventory: 'Tồn kho',
        Home: 'Trang chủ',
        'machine / spare part': 'máy / phụ tùng',
        'Machine / inventory': 'Máy / tồn kho',
        'Stock overview and material consumption history.': 'Tổng quan tồn kho và lịch sử sử dụng vật tư.',
        'Materials breadcrumb': 'Điều hướng vật tư',
        'Inventory breadcrumb': 'Điều hướng tồn kho',
        'Materials overview': 'Tổng quan vật tư',
        'Total machines': 'Tổng số máy',
        'Machines by workshop': 'Số máy theo xưởng',
        'Machine count by workshop': 'Số lượng máy theo xưởng',
        'All teams': 'Tất cả nhóm',
        'Search machines...': 'Tìm máy...',
        'Search machines': 'Tìm máy',
        'Filter by responsible team': 'Lọc theo nhóm phụ trách',
        'Add machine': 'Thêm máy',
        'Edit machine': 'Sửa máy',
        'Edit material': 'Sửa vật tư',
        'Delete machine': 'Xóa máy',
        'Preview machine image': 'Xem trước ảnh máy',
        'No machine image': 'Chưa có ảnh máy',
        'Machine overview': 'Tổng quan máy',
        'No machines match this workshop and filter.': 'Không có máy phù hợp với xưởng và bộ lọc này.',
        materials: 'vật tư',
        'View machine': 'Xem máy',
        'Machine code *': 'Mã máy *',
        'Machine name *': 'Tên máy *',
        'e.g. Drive assembly': 'ví dụ: Cụm truyền động',
        'Used history is adjusted with the + and -': 'Lịch sử sử dụng được điều chỉnh bằng nút + và -',
        'Remove material from this machine': 'Gỡ vật tư khỏi máy này',
        'Install material on this machine': 'Lắp vật tư vào máy này',
        'Quantity to install or return': 'Số lượng lắp hoặc trả',
        Model: 'Model',
        Manufacturer: 'Nhà sản xuất',
        Status: 'Trạng thái',
        Location: 'Vị trí',
        Specifications: 'Thông số kỹ thuật',
        'Related materials': 'Vật tư liên quan',
        'Add material': 'Thêm vật tư',
        Image: 'Ảnh',
        Code: 'Mã',
        Name: 'Tên',
        Supplier: 'Nhà cung cấp',
        'Machine Part': 'Bộ phận máy',
        'Total Used': 'Tổng đã dùng',
        Stock: 'Tồn kho',
        'On Machine': 'Trên máy',
        'Last Change': 'Thay đổi gần nhất',
        'Install /': 'Lắp /',
        'Install / Return': 'Lắp / Trả',
        Return: 'Trả',
        'No related materials recorded.': 'Chưa có vật tư liên quan.',
        'Remove material': 'Gỡ vật tư',
        'Choose the removal reason': 'Chọn lý do gỡ',
        'Select whether this unused material returns to stock, or is being replaced during maintenance.': 'Chọn vật tư chưa dùng được trả về kho hay thay thế trong quá trình bảo trì.',
        'Return unused to stock': 'Trả vật tư chưa dùng về kho',
        'Stock increases; On Machine and Total Issued decrease.': 'Tồn kho tăng; số trên máy và tổng đã cấp giảm.',
        'Maintenance replacement': 'Thay thế bảo trì',
        'Part is removed as scrap; Stock and Total Issued stay unchanged.': 'Linh kiện được loại bỏ; tồn kho và tổng đã cấp không đổi.',
        'Machine material': 'Vật tư máy',
        'Assign material from inventory': 'Gán vật tư từ kho',
        'Select an existing material from Inventory. Material details are managed in the inventory master.': 'Chọn vật tư có sẵn trong kho. Chi tiết vật tư được quản lý tại danh mục tồn kho.',
        'Material information': 'Thông tin vật tư',
        'Material name *': 'Tên vật tư *',
        'Machine assignment': 'Gán cho máy',
        'Machine part': 'Bộ phận máy',
        'Installed qty': 'SL đã lắp',
        'Required qty': 'SL yêu cầu',
        'Machine remark': 'Ghi chú máy',
        'Material not in inventory?': 'Vật tư chưa có trong kho?',
        'Open Inventory and add it first': 'Mở kho và thêm vật tư trước',
        'Material correction': 'Chỉnh sửa vật tư',
        'Edit material row': 'Sửa dòng vật tư',
        'Operating life (months)': 'Hạn sử dụng (tháng)',
        'Material image': 'Ảnh vật tư',
        Remark: 'Ghi chú',
        Active: 'Đang hoạt động',
        Inactive: 'Không hoạt động',
        Maintenance: 'Bảo trì',
        'Storage location': 'Vị trí lưu trữ',
        Description: 'Mô tả',
        'Responsible teams': 'Nhóm phụ trách',
        'Responsible teams *': 'Nhóm phụ trách *',
        Machine: 'Máy',
        Mechanical: 'Cơ khí',
        Water: 'Nước',
        Electrical: 'Điện',
        Automation: 'Tự động hóa',
        'Inventory item': 'Vật tư tồn kho',
        'Basic information': 'Thông tin cơ bản',
        'Stock & lifecycle': 'Tồn kho và vòng đời',
        'Minimum stock': 'Tồn kho tối thiểu',
        'Initial stock': 'Tồn kho ban đầu',
        'Additional information': 'Thông tin bổ sung',
        'Drop image here or Browse': 'Thả ảnh vào đây hoặc chọn tệp',
        'PNG, JPG or WEBP': 'PNG, JPG hoặc WEBP',
        'Import / Export': 'Nhập / xuất',
        'Adjust stock': 'Điều chỉnh tồn kho',
        'Movement details': 'Chi tiết giao dịch',
        Action: 'Thao tác',
        'Add stock (+)': 'Thêm vào kho (+)',
        'Reduce stock (-)': 'Giảm tồn kho (-)',
        'Quantity *': 'Số lượng *',
        Reason: 'Lý do',
        'Reason *': 'Lý do *',
        'Select reason': 'Chọn lý do',
        Received: 'Đã nhận',
        Damaged: 'Hư hỏng',
        Expired: 'Hết hạn',
        Source: 'Nguồn',
        'Manual inventory adjustment': 'Điều chỉnh tồn kho thủ công',
        'Save movement': 'Lưu giao dịch',
        'Current stock': 'Tồn kho hiện tại',
        'Min stock': 'Tồn kho tối thiểu',
        'Material history': 'Lịch sử vật tư',
        'Import logs': 'Lịch sử nhập',
        'Usage logs': 'Lịch sử sử dụng',
        Qty: 'SL',
        By: 'Người thực hiện',
        Link: 'Liên kết',
        Detail: 'Chi tiết',
        List: 'Danh sách',
        Open: 'Mở',
        'All stock': 'Tất cả tồn kho',
        'Low stock': 'Tồn kho thấp',
        Healthy: 'Đủ tồn kho',
        'Filter stock status': 'Lọc trạng thái tồn kho',
        'Search material, supplier, location...': 'Tìm vật tư, nhà cung cấp, vị trí...',
        'Add item': 'Thêm vật tư',
        'Machine List': 'Danh sách máy',
        'History Stock': 'Lịch sử tồn kho',
        'Expiry Date': 'Ngày hết hạn',
        'Operating Life': 'Hạn sử dụng',
        months: 'tháng',
        'Price / Unit': 'Giá / đơn vị',
        'Min Stock': 'Tồn tối thiểu',
        'Import /': 'Nhập /',
        Export: 'Xuất',
        'No inventory records found.': 'Không tìm thấy bản ghi tồn kho.',
        'Previous page': 'Trang trước',
        'Next page': 'Trang sau',
        'Machine list': 'Danh sách máy',
        'Material usage': 'Sử dụng vật tư',
        'No machines are using this material.': 'Không có máy nào đang sử dụng vật tư này.',
        'Archive material': 'Lưu trữ vật tư',
        'No import logs': 'Không có lịch sử nhập',
        'No usage logs': 'Không có lịch sử sử dụng',
        'No model/supplier': 'Chưa có model/nhà cung cấp',
        'No model/manufacturer': 'Chưa có model/nhà sản xuất',
        'Machine image': 'Ảnh máy',
        'Close': 'Đóng',
        'Save changes': 'Lưu thay đổi',
        'Request failed': 'Yêu cầu thất bại',
        'Failed to load suggestions.': 'Không thể tải danh sách gợi ý.',
        'Please select a material from Inventory first.': 'Vui lòng chọn vật tư từ kho trước.',
        'Failed to load material suggestions.': 'Không thể tải gợi ý vật tư.'
    };

    const viUtilityAndEbookTranslations = {
        'Oops!': 'Rất tiếc!',
        '404 Not Found': 'Không tìm thấy trang',
        'Sorry, an error has occured, Requested page not found!':
            'Xin lỗi, trang bạn yêu cầu không tồn tại.',
        'Take Me Home': 'Về trang chủ',
        'Page not found': 'Không tìm thấy trang',
        'Search…': 'Tìm kiếm…',
        'Collapse folders': 'Thu gọn thư mục',
        'Manage chapters': 'Quản lý chương',
        Rename: 'Đổi tên',
        Delete: 'Xóa',
        'Edit chapter': 'Sửa chương',
        'Delete chapter': 'Xóa chương',
        'Manage PDF pages': 'Quản lý trang PDF',
        'Upload files': 'Tải tệp lên',
        'New Folder': 'Thư mục mới',
        'Folder name': 'Tên thư mục',
        Cancel: 'Hủy',
        Save: 'Lưu',
        'New Chapter': 'Chương mới',
        Title: 'Tiêu đề',
        'Description / Content': 'Mô tả / Nội dung',
        'Rename PDF': 'Đổi tên PDF',
        'PDF title': 'Tiêu đề PDF',
        'Loading…': 'Đang tải…',
        'Factory status': 'Trạng thái nhà máy',
    };

    const viPlanningTranslations = {
        'Weekly schedule': 'Lịch bảo trì theo tuần',
        'Maintenance schedule': 'Lịch bảo trì',
        'All months': 'Tất cả các tháng',
        'Previous year': 'Năm trước',
        'Next year': 'Năm sau',
        'First week': 'Tuần bắt đầu',
        'Final week (optional)': 'Tuần kết thúc (không bắt buộc)',
        'Add to plan': 'Thêm vào kế hoạch',
        'Maintenance details': 'Chi tiết bảo trì',
        'Maintenance plan': 'Kế hoạch bảo trì',
        'Maintenance jobs': 'Công việc bảo trì',
        Plan: 'Kế hoạch',
        Week: 'Tuần',
        'Save status': 'Lưu trạng thái',
        'Secondary password': 'Mật khẩu cấp 2',
        'Delete plan': 'Xóa kế hoạch',
        'and its scheduled work and checklist items? This cannot be undone.': 'cùng các công việc đã lên lịch và các mục checklist? Thao tác này không thể hoàn tác.',
        'No maintenance jobs are scheduled for this period and team.': 'Không có công việc bảo trì nào được lên lịch trong khoảng thời gian và nhóm đã chọn.',
        'Choose an existing name': 'Chọn tên có sẵn',
        'Choose an existing plan name': 'Chọn tên kế hoạch có sẵn',
        'Choose a responsible person': 'Chọn người phụ trách',
        'e.g. Monthly pump inspection': 'Ví dụ: Kiểm tra bơm hằng tháng',
        'Checklist item': 'Mục checklist',
        'Remove checklist item': 'Xóa mục checklist',
        'Resize equipment column': 'Thay đổi độ rộng cột thiết bị',
        'Resize team column': 'Thay đổi độ rộng cột nhóm',
        'Resize progress column': 'Thay đổi độ rộng cột tiến độ',
        'Drag to resize': 'Kéo để thay đổi độ rộng',
        scheduled: 'Đã lên lịch',
        'in progress': 'Đang thực hiện',
        skipped: 'Đã bỏ qua',
        'completed late': 'Hoàn thành muộn',
        'Responsible person name must be 180 characters or less.': 'Tên người phụ trách không được vượt quá 180 ký tự.',
        'Repeat interval must be from 1 to 365 weeks.': 'Chu kỳ lặp phải từ 1 đến 365 tuần.',
        'Choose valid ISO weeks.': 'Chọn các tuần hợp lệ.',
        'Choose a valid ISO week.': 'Chọn tuần hợp lệ.',
        'Choose a valid week range.': 'Chọn khoảng tuần hợp lệ.',
        'The final week must not precede the first week.': 'Tuần kết thúc không được trước tuần bắt đầu.',
        'Invalid checklist item.': 'Mục checklist không hợp lệ.',
        'Checklist items must be 240 characters or less.': 'Nội dung checklist không được vượt quá 240 ký tự.',
        'Add at most 60 checklist items.': 'Chỉ được thêm tối đa 60 mục checklist.',
        'Checklist item does not belong to this plan.': 'Mục checklist không thuộc kế hoạch này.',
        'Activate this plan before adding another week.': 'Hãy kích hoạt kế hoạch trước khi thêm tuần.',
        'This plan already has a job in the selected week.': 'Kế hoạch đã có công việc trong tuần được chọn.',
        'Secondary password is required.': 'Vui lòng nhập mật khẩu cấp 2.',
        'Invalid secondary password or secondary authentication is not configured.': 'Mật khẩu cấp 2 không đúng hoặc chưa được thiết lập.',
        'Could not delete the plan. Please try again.': 'Không thể xóa kế hoạch. Vui lòng thử lại.',
        'Late completion can only be recorded for a past week.': 'Chỉ có thể ghi nhận hoàn thành muộn cho tuần đã qua.',
        'This past week is locked. Use Record late completion for unfinished work.': 'Tuần đã qua bị khóa. Chọn “Ghi nhận hoàn thành muộn” cho công việc chưa hoàn thành.',
        'No equipment': 'Không có thiết bị',
        'Select equipment': 'Chọn thiết bị',
        'Select responsible team': 'Chọn nhóm phụ trách',
        'Responsible person': 'Người phụ trách',
        'Enter a name': 'Nhập tên',
        '+ Add machine': '+ Thêm máy',
        'Add a machine, then refresh this page': 'Thêm máy rồi tải lại trang này',
        'Equipment missing?': 'Không tìm thấy thiết bị?',
        'Add machine in Machine Spare Part': 'Thêm máy trong Machine Spare Part',
        'Refresh this page after adding it.': 'Tải lại trang sau khi thêm máy.',
        'Daily schedule': 'Lịch bảo trì',
        'Projects & overhauls': 'Dự án & đại tu',
        'Project portfolio': 'Danh mục dự án',
        'Maintenance Planning': 'Kế hoạch bảo trì',
        'MAINTENANCE OPERATIONS': 'HOẠT ĐỘNG BẢO TRÌ',
        'MAINTENANCE PROJECT': 'DỰ ÁN BẢO TRÌ',
        'Maintenance planning sections': 'Các mục kế hoạch bảo trì',
        'Plan and follow maintenance work across teams.': 'Lập kế hoạch và theo dõi công việc bảo trì giữa các nhóm.',
        'New project': 'Dự án mới',
        'Project planning is not available yet.': 'Chức năng lập kế hoạch dự án hiện chưa khả dụng.',
        'Maintenance schedule is not available yet.': 'Lịch bảo trì hiện chưa khả dụng.',
        'Please contact your admin for assistance.': 'Vui lòng liên hệ quản trị viên để được hỗ trợ.',
        'Open projects': 'Dự án đang mở',
        'Work packages': 'Gói công việc',
        'Across all projects': 'Trên tất cả dự án',
        'Marked done': 'Được đánh dấu hoàn tất',
        'Past due': 'Quá hạn',
        'Unfinished work': 'Công việc chưa hoàn tất',
        Projects: 'Dự án',
        'Portfolio overview and delivery status': 'Tổng quan danh mục và trạng thái triển khai',
        'Search projects': 'Tìm dự án',
        Project: 'Dự án',
        Status: 'Trạng thái',
        Schedule: 'Lịch trình',
        Progress: 'Tiến độ',
        'No projects yet': 'Chưa có dự án',
        'Create a project to start planning maintenance work.': 'Tạo dự án để bắt đầu lập kế hoạch bảo trì.',
        Open: 'Mở',
        'PROJECT SETUP': 'THIẾT LẬP DỰ ÁN',
        'Create project': 'Tạo dự án',
        'Project name': 'Tên dự án',
        'Project ID': 'Mã dự án',
        Overview: 'Tổng quan',
        'Project status': 'Trạng thái dự án',
        Planned: 'Đã lên kế hoạch',
        Active: 'Đang hoạt động',
        Completed: 'Hoàn thành',
        Archived: 'Đã lưu trữ',
        'In Progress': 'Đang thực hiện',
        Low: 'Thấp',
        Normal: 'Bình thường',
        High: 'Cao',
        Urgent: 'Khẩn cấp',
        'Start date': 'Ngày bắt đầu',
        'Due date': 'Ngày đến hạn',
        'Target finish': 'Ngày dự kiến hoàn thành',
        'Unique, lowercase ID used in project links.': 'Mã duy nhất, viết thường, dùng trong liên kết dự án.',
        'Purpose, scope and expected outcome': 'Mục tiêu, phạm vi và kết quả mong đợi',
        'e.g. Tenter Machine Overhaul': 'Ví dụ: Đại tu máy định hình',
        'tenter-overhaul': 'dai-tu-may-dinh-hinh',
        Cancel: 'Hủy',
        'Save changes': 'Lưu thay đổi',
        'PROJECT DETAILS': 'THÔNG TIN DỰ ÁN',
        'Edit project': 'Sửa dự án',
        'Add work package': 'Thêm gói công việc',
        'Project plan, delivery status and team assignments': 'Kế hoạch dự án, tiến độ triển khai và phân công theo nhóm',
        'to': 'đến',
        'No start date': 'Chưa có ngày bắt đầu',
        'work packages': 'gói công việc',
        completed: 'Hoàn thành',
        'Project progress': 'Tiến độ dự án',
        'Unfinished work packages': 'Gói công việc chưa hoàn tất',
        'Project timeline': 'Tiến độ dự án',
        'Manual schedule | drag a bar to move it, drag an end to change duration; predecessor links show task order': 'Lịch thủ công | kéo thanh để đổi ngày, kéo đầu thanh để đổi thời lượng; liên kết thể hiện thứ tự công việc',
        'Zoom out': 'Thu nhỏ',
        'Zoom in': 'Phóng to',
        Fit: 'Vừa màn hình',
        Today: 'Hôm nay',
        'Add project or work package dates to build the timeline.': 'Thêm ngày cho dự án hoặc gói công việc để tạo tiến độ.',
        'Work package': 'Gói công việc',
        'Team workload': 'Khối lượng công việc theo nhóm',
        'Assigned work and estimated effort by maintenance team': 'Công việc được giao và thời lượng ước tính theo nhóm bảo trì',
        Team: 'Nhóm',
        'In progress': 'Đang thực hiện',
        'Estimated effort': 'Thời lượng ước tính',
        'No assigned team workload yet.': 'Chưa có khối lượng công việc được phân cho nhóm.',
        'Daily plan, owners, estimates and delivery status': 'Kế hoạch hằng ngày, người phụ trách, thời lượng ước tính và trạng thái',
        'Planned date': 'Ngày dự kiến',
        'All teams': 'Tất cả nhóm',
        'All statuses': 'Tất cả trạng thái',
        'All priorities': 'Tất cả mức ưu tiên',
        New: 'Mới',
        Blocked: 'Bị chặn',
        Done: 'Hoàn tất',
        Filter: 'Lọc',
        Clear: 'Xóa lọc',
        'Team / assignee': 'Nhóm / người phụ trách',
        Estimate: 'Ước tính',
        Priority: 'Mức ưu tiên',
        'Subtask of': 'Công việc con của',
        'Follows:': 'Theo sau:',
        'No team': 'Chưa có nhóm',
        'No work packages match': 'Không có gói công việc phù hợp',
        'Add work or adjust the filters.': 'Thêm công việc hoặc điều chỉnh bộ lọc.',
        'WORK PACKAGE': 'GÓI CÔNG VIỆC',
        Subject: 'Tên công việc',
        'Parent work package': 'Gói công việc cha',
        'Top-level work': 'Công việc cấp cao nhất',
        Description: 'Mô tả',
        Unassigned: 'Chưa phân công',
        Technician: 'Kỹ thuật viên',
        'Estimate (hours)': 'Ước tính (giờ)',
        'Actual completion': 'Ngày hoàn thành thực tế',
        Predecessors: 'Công việc tiền nhiệm',
        'Lag (calendar days)': 'Độ trễ (ngày lịch)',
        'Select one or more work packages that must happen first. Dates remain manually scheduled.': 'Chọn một hoặc nhiều gói công việc cần thực hiện trước. Ngày vẫn được sắp xếp thủ công.',
        'Work notes': 'Ghi chú công việc',
        'e.g. Inspect main drive gearbox': 'Ví dụ: Kiểm tra hộp số truyền động chính',
        'Scope, checks and acceptance criteria': 'Phạm vi, nội dung kiểm tra và tiêu chí nghiệm thu',
        'Updates, findings and handover notes': 'Cập nhật, phát hiện và ghi chú bàn giao',
        'Edit work package': 'Sửa gói công việc',
        'Save work package': 'Lưu gói công việc',
        'Save project': 'Lưu dự án',
        Checklist: 'Checklist',
        'Create plan': 'Tạo kế hoạch',
        'Add equipment first': 'Trước tiên, hãy thêm thiết bị',
        'first.': 'trước.',
        Overdue: 'Quá hạn',
        'Previous month': 'Tháng trước',
        'Next month': 'Tháng sau',
        'Month and year': 'Tháng và năm',
        'Maintenance team': 'Nhóm bảo trì',
        'No active equipment is available.': 'Không có thiết bị đang hoạt động.',
        'Machine Spare Part': 'Phụ tùng máy móc',
        'MONTHLY COMPLETION': 'HOÀN THÀNH TRONG THÁNG',
        'Equipment / plan': 'Thiết bị / kế hoạch',
        'Monthly progress': 'Tiến độ tháng',
        'maintenance jobs complete': 'công việc bảo trì hoàn thành',
        'checks recorded': 'mục kiểm tra đã ghi nhận',
        overdue: 'quá hạn',
        findings: 'phát hiện',
        Scheduled: 'Đã lên lịch',
        Complete: 'Hoàn tất',
        'Overdue / finding': 'Quá hạn / có phát hiện',
        Skipped: 'Đã bỏ qua',
        'Select a day to view its scheduled jobs. Select a mark to open the checklist.': 'Chọn một ngày để xem công việc đã lên lịch. Chọn ký hiệu để mở checklist.',
        'Work to do': 'Công việc cần làm',
        'Show all plans': 'Hiện tất cả kế hoạch',
        'Team / technician': 'Nhóm / kỹ thuật viên',
        'Frequency / this month': 'Tần suất / tháng này',
        'Checklist progress': 'Tiến độ checklist',
        Actions: 'Thao tác',
        'jobs scheduled this month': 'công việc được lên lịch trong tháng này',
        'checks recorded this month': 'mục đã ghi nhận trong tháng này',
        'standard steps': 'bước tiêu chuẩn',
        Edit: 'Sửa',
        'View checklist': 'Xem checklist',
        'Standard checklist': 'Checklist tiêu chuẩn',
        'Reference for this plan · read only': 'Nội dung tham khảo của kế hoạch · chỉ xem',
        'No active maintenance plans': 'Chưa có kế hoạch bảo trì đang hoạt động',
        'Create a plan to define how often each equipment item is serviced and what work is required.': 'Tạo kế hoạch để xác định tần suất bảo trì thiết bị và các công việc cần thực hiện.',
        'New plan': 'Kế hoạch mới',
        'Plan details': 'Thông tin kế hoạch',
        'Plan name': 'Tên kế hoạch',
        Equipment: 'Thiết bị',
        'Choose equipment': 'Chọn thiết bị',
        'Responsible team': 'Nhóm phụ trách',
        'Choose team': 'Chọn nhóm',
        'Default technician': 'Kỹ thuật viên mặc định',
        'Repeat every': 'Lặp lại mỗi',
        'First due date': 'Ngày đến hạn đầu tiên',
        'Stop after (optional)': 'Ngày kết thúc (không bắt buộc)',
        'Standard work and checklist': 'Công việc tiêu chuẩn và checklist',
        'Standard work / safety notes': 'Công việc tiêu chuẩn / lưu ý an toàn',
        'Scope, shutdown requirements, acceptance notes': 'Phạm vi, yêu cầu dừng máy, ghi chú nghiệm thu',
        'Checklist items': 'Các mục checklist',
        'Add the checks or measurements for each scheduled task.': 'Thêm nội dung kiểm tra hoặc đo lường cho từng công việc đã lên lịch.',
        'Add item': 'Thêm mục',
        Check: 'Kiểm tra',
        Measurement: 'Đo lường',
        'Unit (e.g. bar)': 'Đơn vị (ví dụ: bar)',
        Required: 'Bắt buộc',
        Optional: 'Không bắt buộc',
        Remove: 'Xóa',
        'Optional instruction or acceptance criteria': 'Hướng dẫn hoặc tiêu chí nghiệm thu (không bắt buộc)',
        'Plan active': 'Kế hoạch đang hoạt động',
        'Save plan': 'Lưu kế hoạch',
        'Equipment checklist': 'Checklist thiết bị',
        'Completed Late': 'Hoàn thành muộn',
        'Record late completion': 'Ghi nhận hoàn thành muộn',
        'No checklist items.': 'Chưa có mục checklist.',
        'required check remains before completion.': 'mục bắt buộc còn lại trước khi hoàn tất.',
        'required checks remain before completion.': 'mục bắt buộc còn lại trước khi hoàn tất.',
        'Add a note to each failed check before completion.': 'Hãy ghi chú cho từng mục không đạt trước khi hoàn tất.',
        'Required checks are recorded;': 'Đã ghi nhận các mục bắt buộc;',
        'optional check remains unrecorded.': 'mục tùy chọn chưa được ghi nhận.',
        'optional checks remain unrecorded.': 'mục tùy chọn chưa được ghi nhận.',
        'All checklist items have a recorded result.': 'Tất cả mục checklist đã có kết quả.',
        'Add image': 'Thêm ảnh',
        'Open photo evidence': 'Mở ảnh bằng chứng',
        'Not checked': 'Chưa kiểm tra',
        Pass: 'Đạt',
        Fail: 'Không đạt',
        'N/A': 'Không áp dụng',
        Result: 'Kết quả',
        'Note or finding': 'Ghi chú hoặc phát hiện',
        'Describe the result or finding': 'Mô tả kết quả hoặc phát hiện',
        'Overall status': 'Trạng thái chung',
        'Reason for skipping': 'Lý do bỏ qua',
        'Save checklist': 'Lưu checklist',
        'Save late completion': 'Lưu hoàn thành muộn',
        'Hide checklist': 'Ẩn checklist',
        'Loading checklist…': 'Đang tải checklist…',
        'This plan has no checklist items yet.': 'Kế hoạch này chưa có mục checklist.',
        'Each checklist item can have up to 5 photos.': 'Mỗi mục checklist có thể đính kèm tối đa 5 ảnh.',
        'Each photo must be 10 MB or smaller.': 'Mỗi ảnh phải có dung lượng tối đa 10 MB.',
        'Uploading image…': 'Đang tải ảnh lên…',
        'Upload failed': 'Tải ảnh lên thất bại',
        'Select a valid visit status.': 'Chọn trạng thái công việc hợp lệ.',
        'Choose a valid visit status.': 'Chọn trạng thái công việc hợp lệ.',
        'Review the checklist values and try again.': 'Kiểm tra lại các giá trị checklist rồi thử lại.',
        'Complete every required checklist item before closing this visit.': 'Hoàn tất tất cả mục checklist bắt buộc trước khi đóng công việc.',
        'Add a note for each failed checklist item.': 'Thêm ghi chú cho mỗi mục checklist không đạt.',
        'Enter a numeric reading for every measurement item.': 'Nhập số đo cho từng mục đo lường.',
        'Add a reason before skipping this maintenance visit.': 'Thêm lý do trước khi bỏ qua công việc bảo trì.',
        'A closed maintenance visit cannot be reopened.': 'Không thể mở lại công việc bảo trì đã đóng.',
        'This past maintenance visit is closed and cannot be changed.': 'Công việc bảo trì quá hạn này đã đóng và không thể thay đổi.',
        'Late completion can only be recorded for a past-due maintenance visit.': 'Chỉ có thể ghi nhận hoàn thành muộn cho công việc đã quá hạn.',
        'Record late completion must close a past-due visit as completed.': 'Ghi nhận hoàn thành muộn phải chuyển công việc quá hạn sang trạng thái hoàn thành.',
        'Request failed': 'Yêu cầu thất bại',
        'Plan not found.': 'Không tìm thấy kế hoạch.',
        'Checklist item not found.': 'Không tìm thấy mục checklist.',
        'Checklist photo not found.': 'Không tìm thấy ảnh checklist.',
        'Maintenance visit not found.': 'Không tìm thấy lượt bảo trì.',
        'Project not found.': 'Không tìm thấy dự án.',
        'Work package not found.': 'Không tìm thấy gói công việc.',
        'Task not found.': 'Không tìm thấy công việc.',
        'Clear filters': 'Xóa bộ lọc',
        'Filter by': 'Lọc theo',
        Daily: 'Hằng ngày',
        Weekly: 'Hằng tuần',
        Monthly: 'Hằng tháng',
        Quarterly: 'Hằng quý',
        Semiannual: 'Nửa năm',
        Annual: 'Hằng năm',
        'day(s)': 'ngày',
        'week(s)': 'tuần',
        'month(s)': 'tháng',
        'quarter(s)': 'quý',
        '6-month period(s)': 'chu kỳ 6 tháng',
        'year(s)': 'năm',
        'period(s)': 'chu kỳ',
        Su: 'CN',
        Mo: 'T2',
        Tu: 'T3',
        We: 'T4',
        Th: 'T5',
        Fr: 'T6',
        Sa: 'T7',
        Preview: 'Xem trước',
        'Gantt design preview': 'Xem trước thiết kế Gantt',
        'Sample project and work packages. Drag or resize a bar to preview scheduling; changes are not saved. This preview does not read or change database records.': 'Dự án và gói công việc mẫu. Kéo hoặc đổi kích thước thanh để xem lịch; thay đổi không được lưu và không đọc hay sửa dữ liệu cơ sở dữ liệu.',
        'Open project portfolio': 'Mở danh mục dự án',
        'Not scheduled': 'Chưa lên lịch',
        'Preview only - not saved': 'Chỉ xem trước — chưa lưu',
        'Saving...': 'Đang lưu...',
        'Schedule saved': 'Đã lưu lịch',
        'Unsaved schedule change': 'Thay đổi lịch chưa được lưu',
        'Change start date': 'Đổi ngày bắt đầu',
        'Change finish date': 'Đổi ngày kết thúc',
        'Apply': 'Chạy',
        'No maintenance jobs are scheduled for this month and team.': 'Không có công việc bảo trì nào được lên lịch cho tháng và nhóm này.',
        'No target date': 'Chưa có ngày mục tiêu',
        'Planned and active': 'Đã lên kế hoạch và đang hoạt động',
        'Show work planned on date': 'Hiện công việc được lên lịch trong ngày',
        'Add work packages to start building this project schedule.': 'Thêm gói công việc để bắt đầu lập lịch cho dự án này.',
        'No active equipment is available. Add equipment in': 'Không có thiết bị đang hoạt động. Thêm thiết bị trong',
        'Frequency': 'Tần suất',
        Measure: 'Đo lường',
        'Enter a value': 'Nhập giá trị',
        'Not applicable': 'Không áp dụng',
        'Checklist photo evidence': 'Ảnh bằng chứng checklist',
        'Standard maintenance checklist': 'Checklist bảo trì tiêu chuẩn',
        'Maintenance checklist': 'Checklist bảo trì',
        'Preview only': 'Chỉ xem trước',
        'request failed': 'yêu cầu thất bại',
        'Task name is required.': 'Cần nhập tên công việc.',
        'Choose a valid task status.': 'Chọn trạng thái công việc hợp lệ.',
        'Choose a valid priority.': 'Chọn mức ưu tiên hợp lệ.',
        'Dates must use YYYY-MM-DD format.': 'Ngày phải theo định dạng YYYY-MM-DD.',
        'Due date must be on or after the start date.': 'Ngày đến hạn phải bằng hoặc sau ngày bắt đầu.',
        'Progress must be between 0 and 100.': 'Tiến độ phải từ 0 đến 100.',
        'Estimated hours must be zero or more.': 'Số giờ ước tính phải từ 0 trở lên.',
        'Project name is required.': 'Cần nhập tên dự án.',
        'Project ID must be 2-40 lowercase letters, numbers, dashes, or underscores.': 'Mã dự án phải dài 2–40 ký tự, gồm chữ thường, số, dấu gạch ngang hoặc gạch dưới.',
        'Choose a valid project status.': 'Chọn trạng thái dự án hợp lệ.',
        'Target finish must be on or after the start date.': 'Ngày mục tiêu phải bằng hoặc sau ngày bắt đầu.',
        'That project ID is already in use.': 'Mã dự án này đã được sử dụng.',
        'Parent work package must belong to this project.': 'Gói công việc cha phải thuộc dự án này.',
        'Finish date must be on or after the start date.': 'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.',
        'Choose valid predecessors.': 'Chọn công việc tiền nhiệm hợp lệ.',
        'Lag must be between -365 and 365 days.': 'Độ trễ phải từ -365 đến 365 ngày.',
        'Choose an active equipment item.': 'Chọn thiết bị đang hoạt động.',
        'Plan name is required.': 'Cần nhập tên kế hoạch.',
        'Choose a maintenance team.': 'Chọn nhóm bảo trì.',
        'Choose an active technician.': 'Chọn kỹ thuật viên đang hoạt động.',
        'Choose a valid recurrence.': 'Chọn chu kỳ lặp hợp lệ.',
        'Repeat interval must be from 1 to 365.': 'Khoảng lặp phải từ 1 đến 365.',
        'Schedule dates must use YYYY-MM-DD format.': 'Ngày lịch phải theo định dạng YYYY-MM-DD.',
        'End date must be on or after the first due date.': 'Ngày kết thúc phải bằng hoặc sau ngày đến hạn đầu tiên.',
        'Add between 1 and 60 checklist items.': 'Thêm từ 1 đến 60 mục checklist.',
        'Choose a valid checklist item type.': 'Chọn loại mục checklist hợp lệ.',
        'Add a unit for every measurement item.': 'Thêm đơn vị cho từng mục đo lường.',
        'Only JPEG, PNG and WebP photos are allowed.': 'Chỉ chấp nhận ảnh JPEG, PNG và WebP.',
        'Choose a photo to upload.': 'Chọn ảnh cần tải lên.',
        'The selected photo is empty.': 'Ảnh đã chọn không có dữ liệu.',
        'The selected file is not a valid JPEG, PNG or WebP image.': 'Tệp đã chọn không phải ảnh JPEG, PNG hoặc WebP hợp lệ.',
        'Choose a valid date.': 'Chọn ngày hợp lệ.',
        'Choose a valid status.': 'Chọn trạng thái hợp lệ.',
        'Checklist item does not belong to this maintenance visit.': 'Mục checklist không thuộc công việc bảo trì này.',
        'A work package cannot depend on itself.': 'Một gói công việc không thể phụ thuộc vào chính nó.',
        'Choose a predecessor from this project.': 'Chọn công việc tiền nhiệm trong dự án này.',
        'This predecessor would create a circular schedule.': 'Công việc tiền nhiệm này sẽ tạo thành lịch lặp vòng.',
        'Error loading': 'Lỗi khi tải dữ liệu',
    };

    const viPageDescriptionTranslations = {
        'Latest readings by factory': 'Chỉ số đo gần nhất theo nhà máy',
        'Monitor environmental conditions across all workshops in real time.':
            'Theo dõi điều kiện môi trường tại tất cả xưởng theo thời gian thực.',
        'Factory power distribution status': 'Tình trạng phân phối điện nhà máy',
        'Solar and EVN cost insight - PNS CHUN':
            'Phân tích chi phí điện mặt trời và EVN - PNS CHUN',
        'Compare total metered electricity use with the EVN and solar data shown on this website.':
            'So sánh tổng điện năng đo được với dữ liệu EVN và điện mặt trời trên website.',
        'Reports and analytics': 'Báo cáo và phân tích',
    };

    // Older templates still emit these Korean source strings. Keep them isolated
    // so they can be removed when those templates are fully converted to English.
    const viLegacySourceTranslations = {
        '전체 작업장의 환경을 실시간으로 모니터링합니다':
        'Theo dõi điều kiện môi trường tại tất cả xưởng theo thời gian thực.',
        '공장별 최근 측정값': 'Chỉ số đo gần nhất theo nhà máy',
        '태양광 사용량 보고서': 'Báo cáo sử dụng năng lượng mặt trời',
        '공장 전력 분배 현황': 'Tình trạng phân phối điện nhà máy',
        '보고서 및 분석': 'Báo cáo và phân tích'
    };

    const translations = {
        vi: {
            ...viSharedTranslations,
            ...viNavigationTranslations,
            ...viSolarTranslations,
            ...viElectricityTranslations,
            ...viMachineTranslations,
            ...viElectricityReportTranslations,
            ...viWaterTranslations,
            ...viTenterTranslations,
            ...viDocumentsAndNotesTranslations,
            ...viEnvironmentTranslations,
            ...viMaterialsTranslations,
            ...viUtilityAndEbookTranslations,
            ...viPlanningTranslations,
            ...viPageDescriptionTranslations,
            ...viLegacySourceTranslations
        }
    };

    // A few legacy chart data sources use Vietnamese abbreviations directly.
    // These need an explicit English source map because their authored text is not English.
    const englishSourceTranslations = {
        T1: 'Jan',
        T2: 'Feb',
        T3: 'Mar',
        T4: 'Apr',
        T5: 'May',
        T6: 'Jun',
        T7: 'Jul',
        T8: 'Aug',
        T9: 'Sep',
        T10: 'Oct',
        T11: 'Nov',
        T12: 'Dec',
        'Tốc độ': 'Speed',
        'Bộ đo khổ rộng đầu vào': 'Inlet width sensor',
        'Bộ đo khổ rộng giữa #1': 'Middle width sensor #1',
        'Bộ đo khổ rộng giữa #2': 'Middle width sensor #2',
        'Bộ đo khổ rộng máy định hình': 'Stenter width sensor',
        'Bộ đo khổ rộng đầu ra': 'Outlet width sensor',
        'Overfeed (%) – cấp dư vải': 'Overfeed (%) – fabric overfeed',
        'Feed-in (%) – cấp vải vào': 'Feed-in (%) – fabric feed',
        'Pinning (%) – ghim biên vải': 'Pinning (%) – edge pinning',
        'Delivery (%) – tốc độ đưa vải ra': 'Delivery (%) – fabric delivery speed',
        'Xi lanh làm mát (%)': 'Cooling cylinder (%)',
        'Tỷ lệ kéo vải ra (%)': 'Fabric draw-out ratio (%)',
        'Hút/xả khí đầu ra': 'Outlet air extraction',
        'Cảm biến độ ẩm khí thải': 'Exhaust humidity sensor'
    };

    // ERPMRO templates are authored in Vietnamese. Keep their reverse translations
    // scoped to the standalone ERPMRO layout so the shared pages remain unchanged.
    const erpmroTranslationGroups = window.ErpmroTranslations || {};
    const isErpmroPcAssetsPage = document.documentElement.dataset.i18nPage === 'pc-assets';
    const erpmroEnglishSourceTranslations = Object.assign(
        {},
        ...Object.entries(erpmroTranslationGroups)
            .filter(([group]) => group !== 'pcAssets' || isErpmroPcAssetsPage)
            .map(([, entries]) => entries)
    );

    const reverseVietnameseTranslations = Object.entries(translations.vi).reduce(
        (reverse, [english, vietnamese]) => {
            if (vietnamese && !reverse[vietnamese]) reverse[vietnamese] = english;
            return reverse;
        },
        {}
    );

    // MES was the only page with an older, isolated localisation implementation.
    // Its authored Vietnamese labels remain the Vietnamese source; this table supplies
    // their English counterparts without maintaining a second language control.
    const keyedTranslations = {
        vi: {
            group1: 'Quy trình sản xuất hàng xưởng 1',
            group2: 'Quy trình nhập liệu mua hàng sợi',
            group3: 'Quy trình Dyeing - tạo thẻ tiến hành công đoạn',
            group4: 'Quy trình Dyeing - xưởng 2',
            group5: 'Quy trình Dyeing - xưởng 3',
            group6: 'Quy trình Dyeing - xưởng 4',
            group7: 'Quy trình sản xuất hàng xưởng 2',
            group8: 'Quy trình Sales xuất hàng'
        },
        en: {
            group1: 'PRODUCTION WORKSHOP 1',
            group2: 'PURCHASE YARN',
            group3: 'DYEING - PREPARE CARD',
            group4: 'DYEING - WORKSHOP 2',
            group5: 'DYEING - WORKSHOP 3',
            group6: 'DYEING - WORKSHOP 4',
            group7: 'PRODUCTION WORKSHOP 2',
            group8: 'SALES EXPORT GOODS',
            'group1-text1': 'Receive Order',
            'group1-text2': 'Create Plan',
            'group1-text3': 'Move Plan to Machine',
            'group1-text4': 'Request Yarn',
            'group1-text5': 'Create Plan Yarn Request',
            'group1-text6': 'Scan Yarn Request',
            'group1-text7': 'Print Export Receipt',
            'group1-text8': 'Receive Yarn',
            'group1-text9': 'View Yarn In Stock',
            'group1-text10': 'Move Yarn to Production',
            'group1-text11': 'Production Workshop 1',
            'group1-text12': 'Start new BEAM',
            'group1-text13': 'Start new BEAM from previous Shift',
            'group1-text14': 'Finish BEAM',
            'group1-text15': 'Finish BEAM from previous Shift',
            'group1-text16': 'Finish Shift while BEAM is running',
            'group2-text1': 'Create Invoice Purchase Yarn',
            'group2-text2': 'Create box list',
            'group2-text3': 'Create Label for each box',
            'group2-text4': 'Scan Label',
            'group2-text5': 'View Yarn in Stock',
            'group3-text1': 'View status of running process',
            'group3-text2': 'Create Prepare Card',
            'group4-text1': 'Create Greige Out Plan',
            'group4-text2': 'Scan Greige Out',
            'group4-text3': 'Unrolling',
            'group4-text4': 'Unrolling - Start Process',
            'group4-text5': 'Unrolling - Finish Process',
            'group4-text6': 'Current fabric rolls in stock',
            'group4-text7': 'Greige Roll Ship List',
            'group4-text8': 'Greige Roll Unrolling List',
            'group5-text1': 'Workshop 3 - Input',
            'group5-text2': 'Scouring',
            'group5-text3': 'Scouring - Start Process',
            'group5-text4': 'Scouring - Finish Process',
            'group5-text5': 'Tenter',
            'group5-text6': 'Tenter - Start Process',
            'group5-text7': 'Tenter - Finish Process',
            'group5-text8': 'Scouring and Tenter statistics',
            'group6-text1': 'Workshop 4 - Input',
            'group6-text2': 'Coating',
            'group6-text3': 'Coating - Start Process',
            'group6-text4': 'Coating - Finish Process',
            'group6-text5': 'Coating statistics',
            'group6-text6': 'Inspecting',
            'group6-text7': 'Inspecting statistics',
            'group6-text8': 'Inspecting Roll statistics',
            'group6-text9': 'Inspecting Monthly Report',
            'group6-text10': 'Q.C Roll',
            'group6-text11': 'Q.C Goods Export',
            'group7-text1': 'Receive Order',
            'group7-text2': 'Create Plan',
            'group7-text3': 'Move Plan to Machine',
            'group7-text4': 'View Production Running',
            'group7-text5': 'Create Plan get BEAM',
            'group7-text6': 'Scan QR to get BEAM',
            'group7-text7': 'Receive BEAM and Yarn',
            'group7-text8': 'Move BEAM and Yarn to Production',
            'group7-text9': 'Input Greige Roll finished running',
            'group7-text10': 'Check Greige Roll to move Stock',
            'group7-text11': 'View Greige Roll in Stock',
            'group8-text1': 'View Order',
            'group8-text2': 'Receive Order',
            'group8-text3': 'Prepare Goods',
            'group8-text4': 'Create Label',
            'group8-text5': 'Map PNS barcodes to mpm.sedocamping.com barcodes',
            'group8-text6': 'Create booking',
            'group8-text7': 'Move Goods to booking',
            'group8-text8': 'Print shipping mark like MPM',
            'group8-text9': 'Move Goods to Carton',
            'group8-text10': 'Confirm finished Prepare Process',
            'group8-text11': 'Scan Goods Out',
            'group8-text12': 'Print Export Goods Receipt'
        }
    };

    let currentLanguage = getStoredLanguage();

    function getStoredLanguage() {
        try {
            const savedLanguage =
                localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
            return SUPPORTED_LANGUAGES.has(savedLanguage) ? savedLanguage : DEFAULT_LANGUAGE;
        } catch (error) {
            return DEFAULT_LANGUAGE;
        }
    }

    function preserveWhitespace(source, translated) {
        const leadingWhitespace = source.match(/^\s*/)?.[0] || '';
        const trailingWhitespace = source.match(/\s*$/)?.[0] || '';
        return `${leadingWhitespace}${translated}${trailingWhitespace}`;
    }

    function translatePlanningPattern(source, language) {
        if (language !== 'vi') return '';
        let match = source.match(/^(\d+)\s*\/\s*(\d+) checks recorded(?: this month)?$/);
        if (match) return `Đã ghi nhận ${match[1]} / ${match[2]} mục${source.endsWith('this month') ? ' trong tháng này' : ''}`;
        match = source.match(/^(\d+)\s*\/\s*(\d+) maintenance jobs complete$/);
        if (match) return `${match[1]} / ${match[2]} công việc bảo trì hoàn thành`;
        match = source.match(/^(\d+) active plans?$/);
        if (match) return `${match[1]} kế hoạch đang hoạt động`;
        match = source.match(/^(\d+) plan shown$/);
        if (match) return `Đang hiển thị ${match[1]} kế hoạch`;
        match = source.match(/^(\d+) overdue$/);
        if (match) return `${match[1]} quá hạn`;
        match = source.match(/^(\d+) findings$/);
        if (match) return `${match[1]} phát hiện`;
        match = source.match(/^(\d+) standard steps?$/);
        if (match) return `${match[1]} bước tiêu chuẩn`;
        match = source.match(/^(\d+) jobs scheduled this month$/);
        if (match) return `${match[1]} công việc được lên lịch trong tháng này`;
        match = source.match(/^W(\d+)$/);
        if (match) return `T${match[1]}`;
        match = source.match(/^(\d+) of (\d+) checks recorded$/);
        if (match) return `Đã ghi nhận ${match[1]} trên ${match[2]} mục kiểm tra`;
        match = source.match(/^(\d+) required checks? remain(?:s)? before completion\.$/);
        if (match) return `Còn ${match[1]} mục bắt buộc cần ghi nhận trước khi hoàn thành.`;
        match = source.match(/^Required checks are recorded; (\d+) optional checks? remain(?:s)? unrecorded\.$/);
        if (match) return `Đã ghi nhận các mục bắt buộc; còn ${match[1]} mục tùy chọn chưa được ghi nhận.`;
        match = source.match(/^(\d{4}-\d{2}-\d{2}) · (.+?) · (.+?) · (\d+) of (\d+) checks recorded(?: · (\d+) required checks remaining)?$/);
        if (match) {
            const status = translate(match[3], language);
            const progress = `Đã ghi nhận ${match[4]} trên ${match[5]} mục kiểm tra`;
            const pending = match[6] ? ` · Còn ${match[6]} mục bắt buộc` : '';
            return `${match[1]} · ${match[2]} · ${status} · ${progress}${pending}`;
        }
        match = source.match(/^Edit plan · (.+)$/);
        if (match) return `Sửa kế hoạch · ${match[1]}`;
        match = source.match(/^Add week - (\d{4}-W\d{2})$/);
        if (match) return `Thêm tuần - ${match[1]}`;
        match = source.match(/^Edit or delete (.+)$/);
        if (match) return `Sửa hoặc xóa ${match[1]}`;
        match = source.match(/^Double-click to add a job in W(\d+)$/);
        if (match) return `Nhấp đúp để thêm công việc vào tuần ${match[1]}`;
        match = source.match(/^W(\d+) - (\d+) jobs$/);
        if (match) return `Tuần ${match[1]} - ${match[2]} công việc`;
        match = source.match(/^(\d{4}-W\d{2}|W\d+) - Maintenance jobs$/);
        if (match) return `${match[1]} - Công việc bảo trì`;
        match = source.match(/^Plan: (.*?) · Due: (.*?) · Team: (.*?) · Technician: (.+)$/);
        if (match) return `Kế hoạch: ${match[1]} · Hạn: ${match[2]} · Nhóm: ${match[3]} · Kỹ thuật viên: ${match[4]}`;
        match = source.match(/^Add images for (.+)$/);
        if (match) return `Thêm ảnh cho ${match[1]}`;
        match = source.match(/^Remove (.+)$/);
        if (match) return `Xóa ${match[1]}`;
        match = source.match(/^Measurement \((.+)\)$/);
        if (match) return `Số đo (${match[1]})`;
        match = source.match(/^Enter (.+)$/);
        if (match) return `Nhập ${match[1]}`;
        match = source.match(/^Go to (.+) in Work to do$/);
        if (match) return `Đi tới ${match[1]} trong mục Công việc cần làm`;
        match = source.match(/^(.+) \| (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \| preview only$/);
        if (match) return `${match[1]} | ${match[2]} đến ${match[3]} | chỉ xem trước`;
        match = source.match(/^(.+) \| (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/);
        if (match) return `${match[1]} | ${match[2]} đến ${match[3]}`;
        match = source.match(/^(.+) \| (.+) \| (.+) \| (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/);
        if (match) return `${match[1]} | ${match[2]} | ${match[3]} | ${match[4]} đến ${match[5]}`;
        match = source.match(/^(.+) \| (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}) \| (\d+)% complete$/);
        if (match) return `${match[1]} | ${match[2]} đến ${match[3]} | hoàn thành ${match[4]}%`;
        match = source.match(/^(.+), (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2}), (\d+) percent complete$/);
        if (match) return `${match[1]}, từ ${match[2]} đến ${match[3]}, hoàn thành ${match[4]}%`;
        match = source.match(/^(Request failed|Upload failed) \((\d{3})\)$/);
        if (match) return `${match[1] === 'Request failed' ? 'Yêu cầu thất bại' : 'Tải lên thất bại'} (${match[2]})`;
        match = source.match(/^(.+) is locked after the due date\. Use Record late completion to record work done late\.$/);
        if (match) {
            const target = match[1] === 'This checklist' ? 'Checklist này' : 'Việc thêm hoặc xóa ảnh';
            return `${target} đã bị khóa sau ngày đến hạn. Chọn “Ghi nhận hoàn thành muộn” nếu công việc được thực hiện trễ.`;
        }
        return '';
    }

    function translatePmPattern(source) {
        const count = (n, noun) => n + ' ' + noun + (n === '1' ? '' : 's');
        let match = source.match(/^Lịch bảo trì (\d{4})$/);
        if (match) return 'Maintenance schedule ' + match[1];
        match = source.match(/^(Tháng \d{2}\/\d{4}) · số công việc theo nhóm$/);
        if (match) return translate(match[1], 'en') + ' · tasks by machine group';
        match = source.match(/^(\d+) công việc · (\d+) lượt máy$/);
        if (match) return count(match[1], 'task') + ' · ' + count(match[2], 'machine visit');
        match = source.match(/^(\d+) lượt PM · (\d+) quá hạn$/);
        if (match) return count(match[1], 'PM visit') + ' · ' + match[2] + ' overdue';
        match = source.match(/^(\d+) việc$/);
        if (match) return count(match[1], 'task');
        match = source.match(/^(Chưa xong|Đã làm) \((\d+)\)$/);
        if (match) return (match[1] === 'Chưa xong' ? 'Pending' : 'Done') + ' (' + match[2] + ')';
        match = source.match(/^(.+) · (\d+) thiết bị$/);
        if (match) return match[1] + ' · ' + count(match[2], 'machine');
        match = source.match(/^(.+) \/ máy \/ lượt$/);
        if (match) return match[1] + ' per machine per visit';
        match = source.match(/^Người thực hiện · (.+)$/);
        if (match) return 'Performed by · ' + match[1];
        match = source.match(/^Cập nhật (\d{2}\/\d{2}\/\d{4} · \d{2}:\d{2})$/);
        if (match) return 'Updated ' + match[1];
        match = source.match(/^(.+, W\d{2}: )(.+?)( \d+\/\d+)?$/);
        if (match) return match[1] + match[2].split(', ').map((s) => translate(s, 'en')).join(', ') + (match[3] || '');
        return '';
    }

    function translateErpmroPattern(source) {
        const pmText = translatePmPattern(source);
        if (pmText) return pmText;
        let match = source.match(/^Tháng (\d{2}\/\d{4}) · (?:(\d+) lượt PM|số lượt PM)$/);
        if (match) {
            const month = translate('Tháng ' + match[1], 'en');
            return month + (match[2] ? ' · ' + match[2] : '');
        }
        match = source.match(/^Tháng\s+(\d{2})\/(\d{4})$/);
        if (match) {
            const monthDate = new Date(Date.UTC(Number(match[2]), Number(match[1]) - 1, 1));
            return new Intl.DateTimeFormat('en', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC'
            }).format(monthDate);
        }
        match = source.match(/^Tháng\s+(\d{1,2})(?:\s+(\d{4}))?$/);
        if (match && match[2]) {
            const monthDate = new Date(Date.UTC(Number(match[2]), Number(match[1]) - 1, 1));
            return new Intl.DateTimeFormat('en', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC'
            }).format(monthDate);
        }
        if (match) return `Month ${match[1]}`;
        match = source.match(/^Ngày\s+(\d{4}-\d{2}-\d{2})$/);
        if (match) return `Date ${match[1]}`;
        match = source.match(/^Hằng\s+(ngày|tuần|tháng|năm)$/);
        if (match) {
            return {
                ngày: 'Daily',
                tuần: 'Weekly',
                tháng: 'Monthly',
                năm: 'Yearly'
            }[match[1]];
        }
        match = source.match(/^Mỗi\s+(\d+)\s+(ngày|tuần|tháng|năm)$/);
        if (match) {
            const unit = {
                ngày: 'days',
                tuần: 'weeks',
                tháng: 'months',
                năm: 'years'
            }[match[2]];
            return `Every ${match[1]} ${unit}`;
        }
        match = source.match(/^Trạng thái (Theo ngày|Hằng tuần|Tháng \/ quý|Theo năm)$/);
        if (match) return `Status ${translate(match[1], 'en')}`;
        match = source.match(/^(Chưa làm|Đã làm|Chưa tới hạn) · (\d+)$/);
        if (match) return `${translate(match[1], 'en')} · ${match[2]}`;
        match = source.match(/^(Chưa làm|Đã làm|Chưa tới hạn|Quá hạn|Đã lên lịch|Đang thực hiện|Đang làm): (\d+)$/);
        if (match) return translate(match[1], 'en') + ': ' + match[2];
        match = source.match(/^(\d+) lượt PM$/);
        if (match) return match[1] + (match[1] === '1' ? ' PM visit' : ' PM visits');
        match = source.match(/^(\d+) lượt bảo trì$/);
        if (match) return match[1] + (match[1] === '1' ? ' maintenance visit' : ' maintenance visits');
        match = source.match(/^(\d{4}-\d{2}-\d{2}):\s*(\d+)\s+(PM|việc)(?:\s*·\s*(.+?))?(?:\s*·\s*(.+))?$/);
        if (match) {
            const translateList = (value) =>
                value
                    .split(', ')
                    .map((item) => translate(item, 'en'))
                    .join(', ');
            const total = match[3] === 'PM' ? match[2] + ' PM' : translate(match[2] + ' việc', 'en');
            const details = match.slice(4).filter(Boolean).map(translateList);
            return [match[1] + ': ' + total, ...details].join(' · ');
        }
        match = source.match(/^(\d{4}-\d{2}-\d{2})\s*·\s*(.+?)\s*·\s*mở checklist$/);
        if (match) return `${match[1]} · ${translate(match[2], 'en')} · Open checklist`;
        match = source.match(/^(\d+)\s+thiết bị đã chọn$/);
        if (match) return translate(match[1] + ' máy', 'en') + ' selected';
        match = source.match(/^(\d+)\s+thiết bị$/);
        if (match) return translate(match[1] + ' máy', 'en');
        match = source.match(/^(\d+)\s+máy$/);
        if (match) return `${match[1]} ${Number(match[1]) === 1 ? 'machine' : 'machines'}`;
        match = source.match(/^(\d+(?:[.,]\d+)?)\s+cái$/);
        if (match) return `${match[1]} ${Number(match[1].replace(',', '.')) === 1 ? 'pc' : 'pcs'}`;
        match = source.match(/^(\d+)\s+lượt$/);
        if (match) return `${match[1]} occurrences`;
        match = source.match(/^(\d+)\s+ảnh$/);
        if (match) return `${match[1]} photos`;
        match = source.match(/^\+(\d+)\s+trạng thái$/);
        if (match) return `+${match[1]} statuses`;
        match = source.match(/^Trang\s+(\d+)\s*\/\s*(\d+)$/);
        if (match) return `Page ${match[1]} of ${match[2]}`;
        match = source.match(/^T(\d+)$/);
        if (match) return `Month ${match[1]}`;
        match = source.match(/^12 tháng trong năm\s+(\d{4})\s+·\s+Sự cố, vật tư dùng và thời gian dừng ghi nhận$/);
        if (match) return `12 months in ${match[1]} · Recorded incidents, parts used, and downtime`;
        match = source.match(/^Tháng\s+(\d{2}\/\d{4})\s+·\s+(\d+)\s+lượt\s+·\s+(\d+)\s+loại duy nhất\s+·\s+Tồn hiện tại so với lượt ghi nhận$/);
        if (match) return `Month ${match[1]} · ${match[2]} uses · ${match[3]} unique types · Current stock vs recorded uses`;
        match = source.match(/^Máy đứng đầu chiếm\s+(\d+)%\s+tổng sự cố$/);
        if (match) return `Top machine accounts for ${match[1]}% of incidents`;
        match = source.match(/^(.+?)\s+·\s+(\d+)\s+máy$/);
        if (match) return `${match[1]} · ${match[2]} ${Number(match[2]) === 1 ? 'machine' : 'machines'}`;
        match = source.match(/^(\d+(?:[.,]\d+)?)\s+giờ$/);
        if (match) return `${match[1].replace(',', '.')} hr`;
        match = source.match(/^(\d+)\s+lượt · (\d+)\s+loại duy nhất · Tồn hiện tại so với lượt ghi nhận$/);
        if (match) return `${match[1]} uses · ${match[2]} unique types · Current stock vs recorded uses`;
        match = source.match(/^Sự cố và linh kiện ghi trong sửa chữa\s+·\s*(.+)$/);
        if (match) return `Incidents and parts recorded in repairs · ${match[1]}`;
        match = source.match(/^Quá hạn và hạn gần nhất mỗi quy tắc\s+·\s*(\d+)\s+lần theo lịch trong khoảng lọc$/);
        if (match) return `Overdue and next due date for each rule · ${match[1]} scheduled occurrences in the selected range`;
        match = source.match(/^Lọc tổng quan theo\s+(.+)$/);
        if (match) return `Filter overview by ${match[1]}`;
        match = source.match(/^Trong tháng\s+(\d{2}\/\d{4})$/);
        if (match) return `This month · ${match[1]}`;
        match = source.match(/^(\d+)\s+loại duy nhất$/);
        if (match) return `${match[1]} unique types`;
        match = source.match(/^(.+?)\s+·\s+(\d+)\s+sự cố\s+·\s+(\d+)\s+dòng vật tư\s+·\s+(.+?)\s+dừng máy$/);
        if (match)
            return `${translate(match[1], 'en')} · ${match[2]} incidents · ${match[3]} part rows · ${match[4]} downtime`;
        match = source.match(/^(.+?):\s*(\d+)\s+lượt$/);
        if (match) return `${translate(match[1], 'en')}: ${match[2]} occurrences`;
        match = source.match(/^(\d+)\s+sự kiện\s+·\s+(\d+)\s+đã gắn máy\s+·\s+(\d+)\s+cần đối soát\s+·\s+(\d+)\s+sự kiện có ảnh$/);
        if (match) return `${match[1]} events · ${match[2]} linked to machines · ${match[3]} need review · ${match[4]} with photos`;
        match = source.match(/^(\d+)\s+sự kiện\s+·\s+Trang\s+(\d+)\/(\d+)$/);
        if (match) return `${match[1]} events · Page ${match[2]} of ${match[3]}`;
        match = source.match(/^(\d+)\s+thiết bị\s+·\s+Trang\s+(\d+)\/(\d+)$/);
        if (match) return `${match[1]} equipment items · Page ${match[2]} of ${match[3]}`;
        match = source.match(/^(\d+)\s+vật tư\s+·\s+Trang\s+(\d+)\/(\d+)$/);
        if (match) return `${match[1]} parts · Page ${match[2]} of ${match[3]}`;
        match = source.match(/^(\d+)\s+nhóm tài liệu\s+·\s+Trang\s+(\d+)\/(\d+)$/);
        if (match) return `${match[1]} document groups · Page ${match[2]} of ${match[3]}`;
        match = source.match(/^(\d+)\s+thiết bị liên kết$/);
        if (match) return `${match[1]} linked machines`;
        match = source.match(/^Xem chi tiết\s+\((\d+)\s+lần đã dùng\)$/);
        if (match) return `View details (${match[1]} uses)`;
        match = source.match(/^Chốt tồn:\s*(.+)$/);
        if (match) return `Stock confirmed: ${match[1]}`;
        match = source.match(/^Từ lịch sử\s+·\s*(.+)$/);
        if (match) return `From history · ${match[1]}`;
        match = source.match(/^(\d+)\s+lượt sử dụng\s+·\s+(\d+)\s+đợt thay thế$/);
        if (match) return `${match[1]} uses · ${match[2]} replacement events`;
        match = source.match(/^Phân trang sự kiện$/);
        if (match) return 'Event pagination';
        match = source.match(/^Trang\s+(\d+)$/);
        if (match) return `Page ${match[1]}`;
        match = source.match(/^(\d+)\s+ảnh\s+·\s+Xem tất cả$/);
        if (match) return `${match[1]} photos · View all`;
        match = source.match(/^Ảnh sự kiện bảo trì\s+(.+)$/);
        if (match) return `Maintenance event photo ${match[1]}`;
        match = source.match(/^(\d+)\s+thiết bị sẽ được thêm hoặc cập nhật\.$/);
        if (match) return `${match[1]} equipment items will be added or updated.`;
        match = source.match(/^Không có thay đổi hợp lệ cần đồng bộ\.\s+(\d+)\s+thiết bị đã khớp;\s+(\d+)\s+dòng bị bỏ qua do dữ liệu chưa hợp lệ\. Sửa các dòng trong bảng bên dưới trên Google Sheet rồi xem trước lại\.$/);
        if (match) return `No valid changes to sync. ${match[1]} equipment items are already up to date; ${match[2]} rows were skipped because their data is invalid. Fix the rows listed below in Google Sheets, then preview again.`;
        match = source.match(/^Còn\s+(\d+)\s+dòng lỗi khác chưa hiển thị\.$/);
        if (match) return `${match[1]} more rows with issues are not shown.`;
        match = source.match(/^Đồng bộ\s+(\d+)\s+thiết bị$/);
        if (match) return `Sync ${match[1]} equipment items`;
        match = source.match(/^(WS\d):\s+(\d+)\s+thiết bị cần đồng bộ$/);
        if (match) return `${match[1]}: ${match[2]} equipment items to sync`;
        return '';
    }

    function translate(source, language = currentLanguage) {
        if (typeof source !== 'string') return source;
        const normalizedSource = source.trim().replace(/\s+/g, ' ');
        const translated =
            language === 'en'
                ? englishSourceTranslations[normalizedSource] ||
                  (document.documentElement.dataset.i18nScope === 'erpmro'
                      ? erpmroEnglishSourceTranslations[normalizedSource] ||
                        reverseVietnameseTranslations[normalizedSource] ||
                        translateErpmroPattern(normalizedSource)
                      : '')
                : translations[language]?.[normalizedSource] || translatePlanningPattern(normalizedSource, language);
        return translated ? preserveWhitespace(source, translated) : source;
    }

    function translateKey(key, language = currentLanguage) {
        return keyedTranslations[language]?.[key] || '';
    }

    const chartConfigSources = new WeakMap();
    const chartSources = new WeakMap();

    function copyChartText(value) {
        if (typeof value === 'string') return value;
        if (Array.isArray(value)) return value.map(copyChartText);
        return undefined;
    }

    function translateChartText(value) {
        if (Array.isArray(value)) return value.map(translateChartText);
        return typeof value === 'string' ? translate(value) : value;
    }

    function captureChartSource(config) {
        const data = config?.data || {};
        const options = config?.options || {};
        const scales = {};

        Object.entries(options.scales || {}).forEach(([key, scale]) => {
            const text = copyChartText(scale?.title?.text);
            if (text !== undefined) scales[key] = text;
        });

        return {
            labels: copyChartText(data.labels),
            datasetLabels: (data.datasets || []).map((dataset) => copyChartText(dataset?.label)),
            scales,
            title: copyChartText(options.plugins?.title?.text),
            legendTitle: copyChartText(options.plugins?.legend?.title?.text)
        };
    }

    function applyChartTranslation(target, source) {
        if (!target || !source) return;
        const data = target.data || {};
        const options = target.options || {};

        if (source.labels !== undefined) data.labels = translateChartText(source.labels);
        source.datasetLabels.forEach((label, index) => {
            if (label !== undefined && data.datasets?.[index]) {
                data.datasets[index].label = translateChartText(label);
            }
        });

        Object.entries(source.scales).forEach(([key, text]) => {
            const scale = options.scales?.[key];
            if (scale?.title && text !== undefined) scale.title.text = translateChartText(text);
        });

        if (source.title !== undefined && options.plugins?.title) {
            options.plugins.title.text = translateChartText(source.title);
        }
        if (source.legendTitle !== undefined && options.plugins?.legend?.title) {
            options.plugins.legend.title.text = translateChartText(source.legendTitle);
        }
    }

    function prepareChartConfig(config) {
        if (!config || typeof config !== 'object') return config;
        let source = chartConfigSources.get(config);
        if (!source) {
            source = captureChartSource(config);
            chartConfigSources.set(config, source);
        }
        applyChartTranslation(config, source);
        return config;
    }

    function registerChart(chart, config) {
        if (!chart || !config) return;
        const source = chartConfigSources.get(config);
        if (source) chartSources.set(chart, source);
    }

    function getChartInstances() {
        const instances = window.Chart?.instances;
        if (!instances) return [];
        return instances instanceof Map ? [...instances.values()] : Object.values(instances);
    }

    function translateCharts() {
        getChartInstances().forEach((chart) => {
            const source = chartSources.get(chart);
            if (!source) return;
            applyChartTranslation(chart, source);
            try {
                chart.update('none');
            } catch (error) {
                chart.update();
            }
        });
    }

    function shouldSkipTextNode(node) {
        const parent = node.parentElement;
        return (
            !parent ||
            parent.closest(
                'script, style, code, pre, textarea, [contenteditable="true"], [data-i18n-skip]'
            ) ||
            parent.closest('[data-i18n]')
        );
    }

    function setManagedText(node, value) {
        if (node.nodeValue === value) return;
        managedTextNodes.add(node);
        node.nodeValue = value;
    }

    function translateTextNode(node, refreshSource = false) {
        if (shouldSkipTextNode(node)) return;
        if (refreshSource || !sourceText.has(node)) sourceText.set(node, node.nodeValue);
        const original = sourceText.get(node);
        setManagedText(node, translate(original));
    }

    function getAttributeSource(element, attribute) {
        let attributes = sourceAttributes.get(element);
        if (!attributes) {
            attributes = new Map();
            sourceAttributes.set(element, attributes);
        }
        if (!attributes.has(attribute)) attributes.set(attribute, element.getAttribute(attribute));
        return attributes.get(attribute);
    }

    function translateAttributes(element) {
        const attributes = ['title', 'aria-label', 'placeholder', 'data-placeholder', 'data-bs-title'];
        if (element.hasAttribute('data-i18n-label')) attributes.push('label');
        if (element.hasAttribute('data-i18n-alt')) attributes.push('alt');
        attributes.forEach((attribute) => {
            if (!element.hasAttribute(attribute)) return;
            const original = getAttributeSource(element, attribute);
            const translated = translate(original);
            if (translated !== element.getAttribute(attribute))
                element.setAttribute(attribute, translated);
        });
    }

    function translateKeyedElement(element) {
        const key = element.getAttribute('data-i18n');
        if (!key) return;
        if (!sourceText.has(element)) sourceText.set(element, element.textContent);
        const translated = translateKey(key) || translate(key);
        element.textContent = translated || sourceText.get(element);
    }

    function translateElement(element) {
        translateAttributes(element);
        if (element.hasAttribute('data-i18n')) translateKeyedElement(element);
    }

    function translateTree(root) {
        if (!root) return;
        const elementRoot = root.nodeType === Node.ELEMENT_NODE ? root : null;
        if (elementRoot) translateElement(elementRoot);
        const elements = root.querySelectorAll?.('*') || [];
        elements.forEach(translateElement);

        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
            translateTextNode(node);
            node = walker.nextNode();
        }
    }

    function syncSwitches() {
        document.querySelectorAll('[data-language-switch]').forEach((button) => {
            const selected = button.dataset.languageSwitch === currentLanguage;
            button.setAttribute('aria-pressed', String(selected));
        });
    }

    function setLanguage(language, persist = true) {
        if (!SUPPORTED_LANGUAGES.has(language)) return;
        currentLanguage = language;
        document.documentElement.lang = language;
        if (persist) {
            try {
                localStorage.setItem(STORAGE_KEY, language);
                localStorage.setItem(LEGACY_STORAGE_KEY, language);
            } catch (error) {
                // The preference still works for this visit when browser storage is unavailable.
            }
        }
        translateTree(document.documentElement);
        translateCharts();
        syncSwitches();
        window.dispatchEvent(new CustomEvent('app-language-change', { detail: { language } }));
    }

    function observeTranslations() {
        if (!document.body || !window.MutationObserver) return;
        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                if (mutation.type === 'characterData') {
                    const isManaged = managedTextNodes.delete(mutation.target);
                    translateTextNode(mutation.target, !isManaged);
                    return;
                }
                if (mutation.type === 'childList') {
                    mutation.addedNodes.forEach((node) => {
                        if (node.nodeType === Node.TEXT_NODE) translateTextNode(node, true);
                        if (node.nodeType === Node.ELEMENT_NODE) translateTree(node);
                    });
                }
            });
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    }

    function bindSwitches() {
        document.querySelectorAll('[data-language-switch]').forEach((button) => {
            button.addEventListener('click', () => setLanguage(button.dataset.languageSwitch));
        });
    }

    if (document.documentElement.dataset.i18nScope === 'erpmro') {
        const nativeAlert = window.alert.bind(window);
        window.alert = (message) => nativeAlert(translate(String(message)));
    }

    window.AppI18n = {
        getLanguage: () => currentLanguage,
        setLanguage,
        t: translate,
        tKey: translateKey,
        translatePage: () => translateTree(document.documentElement),
        prepareChartConfig,
        registerChart,
        translateCharts
    };

    bindSwitches();
    setLanguage(currentLanguage, false);
    observeTranslations();
})();
