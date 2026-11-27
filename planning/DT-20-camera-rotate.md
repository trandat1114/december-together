# DT-20: Xoay camera 3D (kế hoạch, chưa triển khai)

Trạng thái: **đề xuất, chờ chủ dự án duyệt.** Tính năng này đổi luật camera trong ART_BIBLE §2 (yaw cố định 45°), nên phải được duyệt trước khi code.

## Mục tiêu UX
- Người chơi xoay được quanh tâm màn hình để nhìn sau nhà, sau nhà thờ và các đảo phía sau. Ngoài xoay, không thay đổi gì: vẫn chiếu trực giao, góc nghiêng 35,264°, pan và zoom giữ nguyên cảm giác.
- Mặc định **xoay theo nấc 45°**. Mỗi lần xoay mất 350 ms, ease-out. Hướng xoay ngắn nhất.
- Có thể bật **xoay tự do** trong Settings. Khi thả tay, camera trôi theo quán tính rồi tự hít về nấc 45° gần nhất.
- Không bao giờ xoay ngoài ý muốn:
  - Trên màn cảm ứng, hai ngón chỉ bắt đầu xoay khi góc vặn vượt 12°. Dưới ngưỡng đó, cử chỉ vẫn là pinch-zoom như cũ.
  - Chuột trái vẫn để pan.

| Thiết bị | Thao tác |
|---|---|
| Bàn phím | `Q` / `E`: xoay 45° · `R`: về hướng mặc định |
| Chuột | Kéo chuột phải, hoặc `Alt` + kéo chuột trái: xoay tự do, thả ra thì hít về nấc gần nhất |
| Cảm ứng | Vặn hai ngón; chạm đúp la bàn để về mặc định |
| HUD | La bàn nhỏ ở góc: hai mũi tên ↺ ↻, mũi kim chỉ hướng Bắc; bấm vào kim để reset |

- **Ambient Mode:** camera quay quỹ đạo rất chậm, khoảng 1 vòng mỗi 6 phút, và dừng ngay khi người chơi chạm vào.
- **Giảm chuyển động (reduced motion):** xoay tức thì, không có quán tính, không quay quỹ đạo.
- **Hỗ trợ tiếp cận:** cầu nối phi thị giác thông báo hướng mới (ví dụ: "Hướng nhìn: Đông Bắc"). Mọi thao tác đều làm được bằng bàn phím.

## Kỹ thuật
Mức độ: thấp. Renderer vốn đã chiếu trực giao, không có culling theo camera, và particle đã billboard theo `camRight` / `camUp`.

1. **`camera.ts`**
   - Đổi hằng `ISO_YAW` thành `current.yaw` / `target.yaw`. Mỗi frame tính lại `forward`, `right` và `up`.
   - Yaw được damp theo góc ngắn nhất.
   - `panPixels` và zoom-tại-con-trỏ đã dùng `right` / `forward`, nên tự đúng theo yaw mới.
   - Sau khi xoay, `clampTarget` vẫn giữ nguyên theo trục XZ của thế giới.
2. **`CameraControls`**:
   - Thêm phím Q/E/R.
   - Thêm kéo chuột phải hoặc Alt + kéo.
   - Thêm vặn hai ngón có ngưỡng.
   - Thêm quán tính và hít nấc, kèm tùy chọn `rotateMode: 'snap' | 'free'` trong settings, có validate.
3. **Shader**:
   - Bầu trời và sao: `sky.wgsl` cần parallax theo yaw để sao không dính chặt vào màn hình.
   - Kiểm tra `mesh.wgsl` dòng 485 (`V = -camFwd`): specular đã đúng.
   - Bóng trăng không phụ thuộc camera.
4. **HUD**: widget la bàn trong `hud.ts` (canvas UI sẵn có) và hit-test.
5. **Nhãn tên**: đã chiếu theo `viewProj`, không cần sửa. Chỉ cần kiểm tra declutter khi xoay.

## Rà soát nội dung
Đây là phần rủi ro chính.

- **Bố cục đang giả định "phía camera".** Cần gỡ các chỗ sau:
  - `houseLots` bỏ qua nhà quay lưng về camera (`camDot`, trong `firstSnow.ts`).
  - Bụi cây trong `rimForest` né phía camera.
  - Thùy đảo chính được làm phình về phía camera.
  - Công viên và ruộng chỉ đặt ở phía trước.

  Khi xoay được, mọi phía đều phải "đẹp".
- **Mặt sau của asset.** Cần render contact sheet ở 4 hướng (0°, 90°, 180°, 270°) cho mọi nhà, quầy, nhà thờ và trạm xe để tìm mặt sau trơn hoặc thiếu chi tiết. Sửa bằng Blender (bpy), giới hạn 3 vòng refine mỗi asset.
- **Che khuất.** Ở một số hướng, nhà sẽ che nhân vật và quảng trường. Cân nhắc làm mờ (dither) mái nhà gần camera.

## Kiểm thử và bằng chứng
- **Unit:**
  - `forward`, `right` và `up` trực chuẩn ở mọi yaw.
  - Pan đi theo hướng màn hình sau khi xoay.
  - Zoom-tại-con-trỏ giữ nguyên điểm dưới con trỏ ở mọi yaw.
  - Hít nấc chọn hướng ngắn nhất.
  - Settings validate được `rotateMode`.
- **E2E (Playwright):**
  - Q/E/R.
  - Kéo chuột phải.
  - Vặn hai ngón mô phỏng, gồm trường hợp dưới ngưỡng 12° không được xoay.
  - Reduced motion.
  - Ảnh chụp 4 hướng × 3 mức zoom.
- **Hiệu năng:** đo p95 / 1% low trước và sau khi thêm, không được tụt hơn 5%. Riêng việc xoay không làm tăng draw call.

## Phân công và thứ tự
| Bước | Người làm | Nội dung |
|---|---|---|
| 1 | Codex | Yaw trong camera, controls (bàn phím, chuột, cảm ứng), settings, unit test |
| 2 | Claude | Review, la bàn HUD, parallax bầu trời, ảnh 4 hướng |
| 3 | Claude | Rà soát nội dung: bỏ giả định "phía camera", sửa mặt sau asset, bố cục đẹp ở mọi hướng |
| 4 | Claude | Ambient orbit, giảm chuyển động, e2e, đo hiệu năng; **chủ dự án duyệt** rồi cập nhật ART_BIBLE §2 |
