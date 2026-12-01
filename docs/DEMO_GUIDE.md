# Hướng Dẫn Chạy Thử Nghiệm & Demo Dự Án

Tài liệu này hướng dẫn từng bước cách cài đặt, chạy kiểm thử tự động và trình bày demo trực tiếp hệ thống **Smart Strawberry Greenhouse** trước giảng viên.

---

## 1. Chuẩn bị môi trường (Thực hiện 1 lần)

### 1.1. Cơ sở dữ liệu PostgreSQL
1. Đảm bảo dịch vụ **PostgreSQL** đang chạy trên máy (`localhost:5432`) với database `smart_greenhouse_db` và user `greenhouse_app`.
2. Nếu chưa khởi tạo bảng và dữ liệu mẫu, chạy lần lượt 2 file SQL sau:
   - `greenhouse-backend/database/migrations/001_initial_schema.sql`
   - `greenhouse-backend/database/seeds/001_initial_data.sql`

### 1.2. Cấu hình biến môi trường Backend
Mở file `greenhouse-backend/.env` (được tạo từ `greenhouse-backend/.env.example`) và điền mật khẩu PostgreSQL của bạn vào `DB_PASSWORD`:

```env
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=smart_greenhouse_db
DB_USER=greenhouse_app
DB_PASSWORD=your_password_here
DB_SSL=false
DEVICE_API_TOKEN=dev-device-token
SIMULATION_INTERVAL=5
API_BASE_URL=http://localhost:5000/api/v1
```

### 1.3. Cài đặt thư viện (nếu chưa cài)
- **Frontend** (tại thư mục gốc):
  ```bash
  npm install
  ```
- **Backend** (tại `greenhouse-backend`):
  ```bash
  cd greenhouse-backend
  npm install
  ```
- **Python Sensor Simulator** (tại `greenhouse-backend/simulator`):
  ```bash
  cd greenhouse-backend/simulator
  pip install -r requirements.txt
  ```

---

## 2. Chạy kiểm thử tự động (Chứng minh chất lượng phần mềm)

Trước khi mở giao diện, chạy bộ test tự động của Backend để chứng minh các quy tắc nghiệp vụ, validation và kết nối PostgreSQL hoạt động chính xác:

```bash
cd greenhouse-backend
npm test
```

Kiểm tra nhanh lint và build của Frontend (tại thư mục gốc):

```bash
npm run lint
npm run build
```

---

## 3. Khởi động hệ thống (3 Terminal song song)

- **Terminal 1 — Backend Server & Watchdog (Port 5000):**
  ```bash
  cd greenhouse-backend
  npm start
  ```
- **Terminal 2 — Frontend Dashboard (Port 5173):**
  ```bash
  npm run dev
  ```
  Mở trình duyệt tại: `http://localhost:5173`
- **Terminal 3 — Python Sensor Simulator:**
  ```bash
  cd greenhouse-backend/simulator
  python main.py --scenario normal
  ```

---

## 4. Kịch bản Demo 4 tình huống cho Giảng viên

Sắp xếp màn hình để quan sát đồng thời **Web Dashboard** và **Terminal 3 (Simulator)**.

### Kịch bản 1: Vận hành bình thường (`normal`)
```bash
python main.py --scenario normal
```
- **Quan sát:** Mỗi `5 giây`, Simulator gửi telemetry cho 3 khu vực (`SNS-ZONE-01..03`). Dashboard tự động cập nhật các thẻ KPI và vẽ thêm điểm mới trên **Biểu đồ Lịch sử Telemetry**.

### Kịch bản 2: Tự động hóa Rule Engine (`dry`)
Nhấn `Ctrl + C` ở Terminal 3 rồi chạy:
```bash
python main.py --scenario dry
```
- **Quan sát:** Độ ẩm giá thể giảm dần xuống dưới ngưỡng tối thiểu (`< 60%`). Hệ thống tự động phát lệnh bật bơm tưới nhỏ giọt (`IRRIGATION_PUMP`) ở chế độ `AUTO` với thời lượng `120 giây` (có cooldown `15 phút` sau khi tắt).

### Kịch bản 3: Cơ chế Failsafe chống chạy khô (`tank-low`)
Nhấn `Ctrl + C` ở Terminal 3 rồi chạy:
```bash
python main.py --scenario tank-low
```
- **Quan sát:**
  - Mực nước bồn tụt xuống `< 15%`.
  - Thẻ **Trữ lượng Bồn nước & Failsafe** chuyển sang cảnh báo đỏ `ERR_WATER_TANK_DEPLETED`.
  - Tab **Nhật ký Sự cố & Lỗi** tự động ghi nhận cảnh báo từ Rule Engine.
  - Khi thử bấm công tắc bật bơm thủ công trên Dashboard, hệ thống **chặn không cho bật bơm** để bảo vệ phần cứng.

### Kịch bản 4: Chặn dữ liệu cảm biến lỗi (`fault`)
Nhấn `Ctrl + C` ở Terminal 3 rồi chạy:
```bash
python main.py --scenario fault
```
- **Quan sát:**
  - `SNS-ZONE-01` gửi nhiệt độ lỗi `-127.0°C`.
  - Terminal Simulator hiển thị `HTTP 422` (Backend từ chối lưu dữ liệu rác vào bảng `telemetry`).
  - Tab **Nhật ký Sự cố & Lỗi** ghi nhận cảnh báo `[ERR_SENSOR_MALFUNCTION]`.

---

## 5. Kiểm chứng lưu trữ bền vững trên PostgreSQL
1. Vào tab **Sơ đồ & Ngưỡng Vùng**, thay đổi một ngưỡng (ví dụ `Nhiệt độ bật quạt Max`) và bấm **Lưu ngưỡng**.
2. Vào tab **Nhật ký Sự cố & Lỗi**, bấm **Đánh dấu đã xử lý** ở một cảnh báo đang `OPEN`.
3. Nhấn **F5** tải lại trang: các thay đổi về ngưỡng, trạng thái `RESOLVED` và biểu đồ lịch sử vẫn được giữ nguyên từ PostgreSQL.

---

## 6. Checklist chuẩn bị trước giờ bảo vệ
- [ ] PostgreSQL service đang chạy và đã có dữ liệu seed.
- [ ] Đã điền đúng `DB_PASSWORD` trong `greenhouse-backend/.env`.
- [ ] Đã chạy `npm test` (trong `greenhouse-backend`) và chụp ảnh kết quả PASS.
- [ ] Quay sẵn 1 video ngắn (~2–3 phút) chạy đủ 4 kịch bản trên để dự phòng sự cố mạng/máy chiếu.

