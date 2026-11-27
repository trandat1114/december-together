# Quy tắc trang trí thực tế (decor rules)

Bắt buộc khi đặt nhà, tiểu cảnh và đồ trang trí, dù bằng code layout (`src/game/firstSnow.ts`) hay đặt tay. Câu hỏi kiểm tra cho mọi vật: **ngoài đời thật, có ai đặt nó ở đó không?** Mỗi quy tắc dưới đây xuất phát từ một lỗi chủ dự án đã chỉ ra. Phần trong ngoặc là chỗ code đang thực thi quy tắc.

## Cửa và lối vào
- **Vùng cửa** là dải rộng 1,8 m, sâu 2,8 m tính từ bậc cửa.
  - Không cắm cột đèn, cột biển hay cột dây đèn trong vùng này (`inDoorZone`).
  - Không đặt quà, ghế, cây hay vật cản chắn lối vào.
- **Quà, chậu cây, đèn lồng cạnh cửa:** đặt sát tường hai bên bậc thềm, không đặt giữa lối.
- **Khu chặt và chứa củi:** đặt bên hông hoặc phía sau nhà, không đặt trước cửa.

## Quà và cây thông
- Vòng quà chỉ đặt quanh một cây thông có thật. Cây bị dời thì quà dời theo; cây bị bỏ thì không có quà (`treeWithGifts`).
- Quà không được nằm trong hoặc bị che bởi vật khác (biển, quầy, tường). Chồng quà thì hộp nhỏ nằm trên hộp to.

## Đèn và nguồn sáng
- Đèn đường:
  - cách nhau ít nhất 4,2 m (`LAMP_SPACING`);
  - đứng ở mép vỉa hè phía ngoài;
  - không đứng giữa đám đông, trên bếp lửa, ghế hay gốc cây (`lamp`).
- Bếp lửa và lửa trại không nằm dưới cột đèn: tự trượt ra xa (`placeWithSockets`).
- Dây đèn luôn treo giữa hai cột, mái hoặc cây. Không có bóng đèn lơ lửng.

## Đường và lối đi
- Không vật nào nằm trên lòng đường, vỉa hè, vạch qua đường, đảo phân làn hay phần nhựa đường ở góc giao lộ (`offRoad`, `onJunctionAsphalt`).
- Người đi bộ chỉ đi trên vỉa hè, lối sỏi và vạch qua đường. Ai lỡ xuống lòng đường phải lên lại ngay (`escapeRoad`).
- Ghế ở trạm xe buýt quay ra phía đường.

## Ghế, cây, hàng rào
- Ghế quay mặt về thứ đáng nhìn: cây thông, hồ, bếp lửa, sân khấu, đường phố. Không quay mặt vào tường hay bụi cây.
- Cây, bụi, đá không mọc vào ghế, hàng rào, quầy hay nhà; cách chân đế ít nhất 0,45 m (`place`).
- Cây trồng thành lùm và hàng có nhịp không đều, nhiều loài, nhiều cỡ. Không rải đều như rắc muối.

## Công năng theo khu
- **Đảo nông nghiệp:** nhà trại cạnh đường; ruộng ở khu riêng, không có nhà nằm trên ruộng; nhà kính xếp thành hàng; có lối sỏi giữa các thửa.
- **Quảng trường:** quầy ăn có bàn ghế đi kèm; quầy hàng nhiều loại (đồ trang trí, đồ len, đồ chơi), không chỉ toàn đồ ăn.
- **Sân chơi trẻ em:** cầu trượt, xích đu, bập bênh đặt cách nhau đủ chỗ chơi; có ghế cho phụ huynh ở rìa.

## Kiểm tra trước khi commit
- Chụp cận (zoom ≥ 1,6) từng tiểu cảnh mới bằng `zz-shots`. Soi các lỗi vật chồng vật, vật bị che, cột trước cửa, vật trên đường.
- Model mới phải qua [MODEL_CHECKLIST.md](MODEL_CHECKLIST.md).
