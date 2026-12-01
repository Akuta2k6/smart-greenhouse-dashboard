# Tóm Tắt Thay Đổi (v1.2 → v1.3)

## 1. Backend & Database (`greenhouse-backend/`)
- **Chuyển trạng thái sang PostgreSQL:** Xóa lưu trữ RAM (`src/data/systemState.js`); đọc/ghi mực nước bồn và trạng thái thiết bị trực tiếp từ PostgreSQL trong `src/services/greenhouseService.js`.
- **Rule Engine & Watchdog:**
  - Thêm `src/rules/ruleEngine.js` (logic thuần không I/O): tưới ngắt quãng (`120s`, cooldown `15 phút`), tắt sớm khi ẩm đạt ngưỡng, hysteresis quạt/lưới che (`5%` ẩm / `1°C`), cảnh báo chống lặp `10 phút`.
  - Thêm `src/services/watchdogService.js` (chạy mỗi `5s` trong `server.js`): tự tắt bơm khi hết xung, hết hạn `MANUAL_OVERRIDE` sau `30 phút`, đánh dấu node/zone `OFFLINE` sau `60 giây`.
- **Mở rộng REST API & Validation:**
  - Mở rộng từ 3 endpoint lên **8 nhóm API** (`src/routes/greenhouseRoutes.js`): bổ sung lịch sử telemetry, trạng thái actuators từ DB, `GET/PUT` 8 ngưỡng theo zone (kiểm tra `Number.isFinite`, trả `422`), danh sách và xử lý `incidents`.
  - Siết validation ở `src/rules/actuatorRules.js` (chặn bật bơm khi `waterTankLevel` là `null` hoặc `< 15%`) và tự ghi nhận `[ERR_SENSOR_MALFUNCTION]` vào `incidents` khi nhận gói telemetry lỗi `422`.
- **Thiết lập DB & Tests:**
  - Thêm `database/setup.js` (`npm run db:setup` / `db:reset`) và `.env.example` để khởi tạo đủ 10 bảng + seed data.
  - Cập nhật `tests/greenhouse.test.js` (bỏ `systemState`) và thêm `tests/ruleEngine.test.js` (**20/20** tests PASS).

## 2. Frontend (`src/`) & Simulator
- **Nâng cấp Dashboard (`src/App.jsx`, `src/services/api.js`):** Nâng nhãn từ `v1.2` lên `v1.3`; nối dữ liệu thật cho 3 actuator (`IRRIGATION_PUMP`, `VENTILATION_FAN`, `SHADE_NET`), `incidents` (kèm nút `Đánh dấu đã xử lý`), thêm biểu đồ lịch sử Recharts, form chỉnh 8 ngưỡng theo zone, và lấy `waterTankLevel` theo `recordedAt` mới nhất.
- **Dọn dẹp mã thừa:** Xóa `src/App.css`, `src/assets/`, `public/icons.svg` và `loginUser` chưa dùng trong `src/services/api.js`.
- **Simulator (`simulator/sensor_simulator.py`):** Chỉnh mực nước mặc định `WATER_TANK_LEVEL = 75.0` để kịch bản `normal` chạy bình thường và chỉ kích hoạt failsafe khi chạy `--scenario tank-low`.

## 3. Tài liệu (`docs/`)
- Bổ sung `docs/DEMO_GUIDE.md` và cập nhật báo cáo cuối kỳ `docs/Bao_cao_Cuoi_ky_Smart_Strawberry_Greenhouse.docx` đồng bộ với mã nguồn thực tế.

