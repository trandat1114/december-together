# Checklist tránh lỗi phổ biến khi tạo model 3D

Bắt buộc cho mọi asset nguồn (`tools/asset-factory/*.py`, file `.blend`) và mọi mesh dựng bằng code (`MeshBuilder`), dù do Claude, Codex hay người làm. Phải kiểm tra trước khi export và trước khi đưa asset vào scene.

## Geometry
- [ ] Không có mặt (face) bị trùng nhau.
- [ ] Không có vật thể (mesh) bị duplicate ngoài ý muốn.
- [ ] Không có polygon chồng lên nhau gây Z-Fighting.
- [ ] Không có đỉnh (vertex) hoặc cạnh (edge) thừa.
- [ ] Không có mặt bị ẩn bên trong model mà không cần thiết.
- [ ] Độ dày vật thể hợp lý; không dùng plane cho vật thể cần đổ bóng.

## Normal & Shading
- [ ] Tất cả normal đều hướng đúng chiều.
- [ ] Đã Recalculate Normals trước khi export.
- [ ] Không xuất hiện vùng tối hoặc sáng bất thường do normal lỗi.
- [ ] Đã kiểm tra Smooth Shading và Auto Smooth phù hợp.

## UV & Texture
- [ ] UV không bị chồng ngoài ý muốn.
- [ ] Texture không bị kéo giãn (stretching).
- [ ] Không có seam lộ rõ ở vị trí quan trọng.
- [ ] Đã kiểm tra texture ở khoảng cách gần và xa.

## Ánh sáng & Shadow
- [ ] Không xuất hiện shadow acne.
- [ ] Không xuất hiện light bleeding.
- [ ] Đã kiểm tra model dưới nhiều góc chiếu sáng khác nhau.
- [ ] Cạnh tiếp xúc với sàn hoặc tường không bị hở gây lọt sáng.

## Tối ưu hóa
- [ ] Polycount phù hợp với mục tiêu dự án.
- [ ] Chi tiết nhỏ được bake vào normal map nếu có thể.
- [ ] Đã xóa lịch sử modifier không cần thiết.
- [ ] Đã Apply Scale / Rotation trước khi export.

## Kiểm tra trong engine
- [ ] Ở khoảng cách gần.
- [ ] Ở khoảng cách xa (LOD nếu có).
- [ ] Dưới nhiều góc camera.
- [ ] Với bóng đổ thời gian thực.
- [ ] Xuyên vật thể (clipping).
- [ ] Trong môi trường thực tế của game.

## Những lỗi cần tránh nhất
- ❌ Z-Fighting (mặt trùng nhau)
- ❌ Normal ngược
- ❌ Shadow acne
- ❌ Light bleeding
- ❌ Mesh hở
- ❌ Texture stretching
- ❌ Pivot đặt sai vị trí
- ❌ Scale không đồng nhất
- ❌ Polycount quá cao
- ❌ UV chồng hoặc UV vượt ngoài atlas

## Áp dụng cho pipeline của dự án
Mỗi quy tắc dưới đây xuất phát từ một lỗi đã thật sự xảy ra trong dự án này.

- **Tam giác diện tích 0 (suy biến).**
  - Không có pháp tuyến, nên shader ra NaN và bloom loang thành ô vuông đen lớn trên màn hình.
  - `MeshBuilder.flatTri` hiện tự bỏ qua loại tam giác này; trong bpy dùng *Merge by Distance* và *Delete Loose*.
  - Không tạo điểm trùng nhau khi dựng quạt (fan) hoặc dải (strip).
- **Bề mặt phẳng nằm chồng nhau** (đường, vỉa hè, góc bo, vạch sơn, thảm, đảo phân làn).
  - Mỗi lớp phải cao hơn lớp dưới ít nhất khoảng 2 mm, như `ROAD_Y`/`WALK_Y` cộng thêm `index × 0.002`.
  - Không đặt hai mesh phẳng ở cùng độ cao.
- **Quy ước trục và gốc tọa độ.**
  - Blender Z-up; mặt trước là −Y (thành +Z trong game); đơn vị mét.
  - Gốc (origin) đặt ở tâm, sát mặt đất, trừ khi asset ghi rõ khác.
  - Apply transform trước khi export.
- **Phần chuyển động** (ghế xích đu, ngựa vòng quay, bản lề…).
  - Làm thành asset riêng, pivot đặt đúng chỗ quay hoặc nhún.
  - Không gộp vào mesh tĩnh.
- **Tên vật liệu quyết định cách shader xử lý** (`src/engine/assets/pack.ts`). Đặt sai tên thì sai hiệu ứng:
  - `snow` / `ice` / `flame` / `fire`
  - `bulb` (bóng đèn nhấp nháy)
  - `glass` / `window`
  - `pine` / `leaf` (rung theo gió)
  - `metal` / `wood` / `stone`
  - `rig_<bộ phận>_…` (xương nhân vật)
- **Dự án không dùng texture.**
  - Màu đỉnh và màu vật liệu được giữ phẳng; vật phát sáng dùng `emission`.
  - Mục UV & Texture chỉ áp dụng khi sau này có texture.
- **Polycount:** trong `tri_budget` của metadata asset; kiểm tra bằng `tri_report.py`.
- **Tiếp đất:**
  - Không để vật lơ lửng hoặc cắm xuống đất; thêm ụ tuyết hoặc vòng tuyết bị giẫm ở chân.
  - Chân ghế và thân cây không được xuyên vào vật khác. Scene có `offRoad`, `blocked`, các luật né ghế và chân đế, nhưng vẫn phải kiểm tra lại bằng mắt.
- **Kiểm tra trong engine:**
  - Render bằng `tests/e2e/evidence.spec.ts` (gần, mặc định, xa, toàn cảnh) vào ban đêm, có đèn và bóng.
  - Soi kỹ z-fighting với đường và mặt đất, vệt sáng lọt qua khe, và mesh xuyên nhau.
