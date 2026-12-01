# Hướng Dẫn Sử Dụng & Tìm Hiểu Hệ Thống Smart Strawberry Greenhouse

Tài liệu này giải thích chi tiết nhưng dễ hiểu về cách ứng dụng hoạt động, ý nghĩa các chỉ số, từng chức năng trên giao diện và cách khởi chạy hệ thống.

---

## 1. Ứng dụng này làm gì?
**Smart Strawberry Greenhouse** là hệ thống giám sát và tự động hóa chăm sóc **3 khu vực trồng dâu tây** trong nhà kính:
- `ZONE-STRAWBERRY-01`: Khu 1 - Dâu Hana (Nhật Bản)
- `ZONE-STRAWBERRY-02`: Khu 2 - Dâu Tochiotome
- `ZONE-STRAWBERRY-03`: Khu 3 - Dâu Shizuka Premium

Hệ thống hoạt động theo vòng khép kín mỗi **5 giây**:
1. **Cảm biến (hoặc Python Simulator)** đo và gửi 7 thông số môi trường lên máy chủ qua HTTP API.
2. **Backend (Node.js/Express)** kiểm tra tính hợp lệ của dữ liệu, lưu vào **PostgreSQL**, rồi chạy **Rule Engine** để so sánh với ngưỡng cài đặt.
3. Nếu môi trường vượt ngưỡng (quá khô, quá nóng, quá ẩm), hệ thống **tự động bật/tắt** máy bơm, quạt hoặc lưới che nắng và ghi **cảnh báo sự cố**.
4. **Web Dashboard (React)** tự động cập nhật số liệu, vẽ biểu đồ và cho phép người vận hành can thiệp thủ công khi cần.

---

## 2. Giải thích chi tiết 4 Tab trên Giao diện Web

### Tab 1: Tổng quan Telemetry
Đây là màn hình theo dõi chính của khu vực đang chọn (đổi khu vực bằng ô chọn ở góc trên bên phải):
- **4 thẻ KPI môi trường:**
  - **Nhiệt độ không khí (°C):** Lý tưởng từ `18–25°C`; trên `30°C` là mức nguy hiểm.
  - **Độ ẩm giá thể (%):** Độ ẩm của chất nền trồng dâu (mục tiêu `60–80%`). Dưới `60%` cây thiếu nước; quá cao dễ úng rễ.
  - **Độ dẫn điện EC (mS/cm):** Phản ánh nồng độ phân bón hòa tan trong nước tưới.
  - **Độ pH dinh dưỡng:** Độ chua/kiềm của dung dịch dinh dưỡng (chuẩn khoảng `5.5–6.5`).
- **Biểu đồ Lịch sử Telemetry:** Vẽ biến thiên theo thời gian của *Nhiệt độ*, *Độ ẩm không khí* và *Độ ẩm giá thể* (lấy 24 điểm đo gần nhất từ PostgreSQL).
- **Bảng điều khiển Nhanh Thiết bị:** Công tắc bật/tắt nhanh 3 thiết bị chấp hành của khu vực đang chọn.
- **Trữ lượng Bồn nước & Failsafe:** Hiển thị `%` nước còn lại trong bồn chứa chung. Nếu tụt xuống dưới **`15%`**, thẻ chuyển sang màu đỏ (`ERR_WATER_TANK_DEPLETED`) và **tự động khóa máy bơm** để tránh chạy khô gây cháy bơm.

### Tab 2: Sơ đồ & Ngưỡng Vùng
- **Bản đồ phân vùng:** Hiển thị cùng lúc thông số đầy đủ (gồm cả Độ ẩm không khí và Cường độ sáng Lux) của cả 3 khu vực. Nhấn vào một thẻ khu vực để chọn theo dõi và cấu hình cho khu vực đó.
- **Trạng thái màu sắc của khu vực:**
  - `OPTIMAL` (Xanh): Mọi thông số nằm trong ngưỡng an toàn.
  - `WARNING` (Vàng): Có thông số lệch ngưỡng tối ưu (ví dụ đất hơi khô hoặc không khí hơi ẩm).
  - `CRITICAL` (Đỏ): Nhiệt độ vượt ngưỡng nguy hiểm hoặc bồn nước cạn `< 15%`.
  - `OFFLINE` (Đỏ): Cảm biến mất tín hiệu quá `60 giây`.
- **Cấu hình Ngưỡng Rule Engine:** Cho phép chỉnh 8 tham số ngưỡng riêng cho từng khu vực và bấm **Lưu ngưỡng**. Hệ thống tự kiểm tra hợp lệ (ngưỡng dưới phải nhỏ hơn ngưỡng trên; nếu sai sẽ báo lỗi `422`).

### Tab 3: Điều khiển Actuators
Quản lý 3 thiết bị chấp hành của khu vực đang chọn:
- **Bơm tưới nhỏ giọt (`IRRIGATION_PUMP`)**
- **Quạt thông gió đối lưu (`VENTILATION_FAN`)**
- **Lưới che nắng tự động (`SHADE_NET`)**

**Phân biệt `ON/OFF` và `AUTO / MANUAL_OVERRIDE`:**
- `ON` / `OFF` là **trạng thái chạy hay tắt** của thiết bị.
- `AUTO` nghĩa là hệ thống đang tự động điều khiển theo cảm biến.
- Khi bạn **tự tay bấm bật hoặc tắt** trên Web, chế độ sẽ chuyển sang `MANUAL_OVERRIDE` (ghi đè thủ công). Việc bấm `OFF` vẫn hiện `MANUAL_OVERRIDE` là **để Rule Engine không tự ý bật lại ngược với ý bạn** trong lúc bạn đang kiểm tra hoặc bảo trì. Chế độ này sẽ tự động hết hạn sau **30 phút** để trả quyền về `AUTO`.
- Riêng máy bơm, dù bấm bật thủ công vẫn bị **khóa nếu bồn nước `< 15%`** (hoặc chưa có dữ liệu mực nước) và tự động tắt sau tối đa **120 giây**.

### Tab 4: Nhật ký Sự cố & Lỗi
Hiển thị danh sách tối đa 50 cảnh báo gần nhất được lưu trong PostgreSQL:
- `ERR_WATER_TANK_DEPLETED`: Mực nước bồn chứa dưới `15%`, đã khóa bơm.
- `ERR_TEMP_CRITICAL_HIGH`: Nhiệt độ vượt ngưỡng nguy hiểm (`> 30°C`).
- `ERR_ROOT_ROT_RISK`: Độ ẩm giá thể quá cao, nguy cơ úng rễ.
- `ERR_FUNGUS_RISK`: Độ ẩm không khí `> 80%`, nguy cơ nấm mốc xám *Botrytis*.
- `ERR_SENSOR_MALFUNCTION`: Cảm biến gửi dữ liệu lỗi ngoài dải đo (ví dụ `-127°C`).
- `ERR_NODE_OFFLINE`: Cảm biến ngừng gửi dữ liệu quá `60 giây`.

Để tránh làm ngập nhật ký khi lỗi kéo dài, cùng một mã lỗi tại một khu vực chỉ tạo 1 cảnh báo mới mỗi **10 phút**. Sau khi kiểm tra ngoài thực tế xong, người vận hành bấm **Đánh dấu đã xử lý** để chuyển trạng thái từ `OPEN` sang `RESOLVED`.

---

## 3. Các cơ chế tự động chạy ngầm (Rule Engine & Watchdog)
1. **Tưới ngắt quãng (Pulse Irrigation):** Khi đất khô (`< soilHumidMin`) và bồn nước đủ (`>= 15%`), hệ thống chỉ bật bơm trong **`120 giây`**, sau đó bắt buộc nghỉ **`15 phút`** (*Cooldown*) để nước thấm đều rồi mới đánh giá lại — giúp dâu tây không bị úng rễ. Nếu độ ẩm đất đạt ngưỡng tối đa, bơm sẽ tắt sớm.
2. **Biên trễ chống nhấp nháy (Hysteresis):** Quạt bật khi ẩm không khí `> 80%` hoặc nhiệt độ `> tempOptimalMax`, nhưng chỉ tắt khi ẩm giảm xuống `<= 75%` **và** nhiệt độ giảm dưới ngưỡng `1°C`. Tương tự, lưới che nắng chỉ đóng lại khi nhiệt độ giảm dưới ngưỡng nguy hiểm `1°C`. Điều này giúp thiết bị không bị bật/tắt liên tục khi số đo dao động quanh ngưỡng.
3. **Watchdog (chạy mỗi 5 giây):** Độc lập với cảm biến — đảm bảo bơm luôn tự tắt khi hết `120 giây`, tự trả `MANUAL_OVERRIDE` về `AUTO` sau `30 phút` và phát hiện `OFFLINE` nếu cảm biến mất kết nối quá `60 giây`.

---

## 4. Cách cài đặt và sử dụng nhanh

### Bước 1: Chuẩn bị Database & Biến môi trường
1. Điền đúng `DB_PASSWORD` trong file `greenhouse-backend/.env` (mẫu lấy từ `greenhouse-backend/.env.example`).
2. Khởi tạo 10 bảng PostgreSQL và dữ liệu mẫu:
   ```powershell
   cd greenhouse-backend
   npm run db:setup
   ```

### Bước 2: Khởi động 3 thành phần (3 cửa sổ Terminal)
- **Terminal 1 — Backend (Port 5000):**
  ```powershell
  cd greenhouse-backend
  npm start
  ```
- **Terminal 2 — Frontend (Port 5173):**
  ```powershell
  npm run dev
  ```
  Mở trình duyệt tại: `http://localhost:5173`
- **Terminal 3 — Python Sensor Simulator:**
  ```powershell
  cd greenhouse-backend/simulator
  python main.py --scenario normal
  ```

### Bước 3: Thử các kịch bản mô phỏng
Thay đổi tham số `--scenario` ở Terminal 3 để kiểm tra phản ứng của hệ thống:
- `--scenario normal`: Vận hành bình thường.
- `--scenario dry`: Độ ẩm giá thể giảm dần → hệ thống tự bật bơm tưới `120s` (`AUTO`).
- `--scenario tank-low`: Mực nước bồn tụt xuống `< 15%` → kích hoạt Failsafe khóa bơm và báo đỏ.
- `--scenario fault`: Gửi nhiệt độ lỗi `-127°C` → API chặn `HTTP 422` và ghi nhận `ERR_SENSOR_MALFUNCTION`.

