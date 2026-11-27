# December Together — Art Bible v2.1 (consolidated)

Warm Winter Miniatures. TUNIC is the primary quality reference; see [ART_REFERENCES.md](ART_REFERENCES.md). This is a design specification, not validated artwork.

## 1. North Star

December Together là ngôi làng Giáng sinh thu nhỏ, có cảm giác như những căn nhà gỗ thủ công được đặt trên một mô hình mùa đông. Không gian cần bình yên, ấm áp, có nhịp sống nhẹ nhàng và đủ đẹp để người dùng bật Ambient Mode trong lúc học tập hoặc làm việc. Ngôi làng là nhân vật chính, không phải giao diện quản lý hay benchmark. TUNIC là tham chiếu chất lượng về silhouette, hình khối, ánh sáng và bố cục; không sao chép game hoặc tài sản của nó.

**Năm trụ cột:**
- Miniature craftsmanship: hình khối đơn giản nhưng tỷ lệ, silhouette và màu sắc được chăm chút.
- Warmth against winter: ánh sáng hổ phách tương phản tuyết và bóng xanh lạnh.
- Quiet liveliness: tuyết luôn rơi, khói lò sưởi, ánh đèn và nhịp chuyển động nhẹ.
- Pixel-inspired, not pixel-locked: texture thủ công ít chi tiết, không ép toàn màn hình thành pixel art.
- Beauty per triangle: đầu tư bố cục, vật liệu, ánh sáng và silhouette trước khi tăng polygon.

Không dùng màu neon, photorealistic PBR, viền đen dày, voxel thô, texture rối, bloom quá mức, UI kiểu dashboard hoặc hiệu ứng camera rung. Không tạo tuyết bằng cách rải ngẫu nhiên các khối trắng trên mái.

## 2. Camera và world scale

- Orthographic projection, yaw 45°, elevation 35.264° (true isometric). Giữ góc này mặc định. Có thể thử 30° nếu muốn tile 2:1 kiểu dimetric, nhưng không trộn hai chuẩn trong cùng asset preview.
- World right-handed, Y-up, mặt đất XZ. 1 world unit = 1 tile = 1 m quy ước. Front mặc định +Z. Pivot tại tâm footprint, đáy Y=0.
- House footprint 3×3 hoặc 4×4 tile; modular footprints nguyên đơn vị. Snap 0.25 tile cho props; collision dựa trên footprint, không dựa trên mesh chi tiết.
- Camera pan và zoom; không tự xoay trong MVP. Orthographic zoom scale 0.65–2.5× (điều chỉnh sau test). Pan có easing nhẹ, không rung; reduced-motion giảm easing và chuyển động trang trí.
- Canvas render theo viewport; dùng device pixel ratio giới hạn ở quality preset. Ảnh duyệt asset cùng camera, cùng ánh sáng và kích cỡ 512×512.

## 3. Shape language

- Mái nhà dốc, mái tuyết là shell hình khối mềm với mép nhô 0.06–0.14 unit; cửa sổ hơi lớn so với thực tế để nhận diện ở góc xa.
- Tường có tỷ lệ chắc, cửa vòm nhẹ hoặc vuông bo góc; gỗ có một vài thanh lớn, không lạm dụng vân gỗ.
- Bevel chỉ ở cạnh quan trọng: khoảng 0.015–0.05 unit, 1–2 segments. Mặt mái lớn rõ ràng; smooth normals có chọn lọc, không làm mọi khối trông như nhựa.
- Cây thông dùng 3–5 tầng tán không đều, hơi lệch tâm; tuyết theo tán. Props theo ngôn ngữ hình khối tròn nhẹ, dễ đọc.
- 3 motif nhận diện: cửa sổ hổ phách, mái tuyết viền mềm, phụ kiện đỏ trầm/xanh thông. Mỗi asset ưu tiên 1–2 motif, không trang trí mọi bề mặt.
- Hero tree lớn khoảng 5–7 unit, cao hơn nhà thường; nhà nhỏ 2.8–4.2 unit, nhân vật 0.9–1.2 unit. Đây là scale cách điệu, không mô phỏng thực tế.

## 4. Palette — canonical sRGB tokens

| Token | HEX | Vai trò |
|---|---|---|
| night.deep | #182336 | nền trời, UI tối |
| night.blue | #304560 | bóng và môi trường lạnh |
| snow.shadow | #A6BCD2 | tuyết trong bóng |
| snow.base | #D8E5EF | mặt tuyết |
| snow.highlight | #F5F3E8 | tuyết dưới ánh đèn |
| pine.dark | #23453D | tán cây trong bóng |
| pine.base | #426A54 | tán cây |
| cranberry | #A54B46 | mái, nơ, decoration |
| wood.dark | #604439 | khung gỗ |
| wood.base | #98765B | gỗ chính |
| plaster | #D6BF9C | tường |
| amber | #F6B85D | ánh sáng đèn |
| candle | #FFE1A2 | cửa sổ, điểm sáng |
| brass | #BA9459 | kim loại, chi tiết |
| ui.ink | #F4E9D6 | chữ trên nền tối |

Tỷ lệ màu định hướng theo diện tích khung hình: 60% winter neutrals, 30% wood/pine/architecture, 10% festive accents. Không tính đây là phép đo bắt buộc. Hạn chế một asset sử dụng quá 5 màu chính. Dùng màu tuyến tính cho lighting và blend; chuyển sRGB đúng một lần tại output. Palette là màu vật liệu cơ sở, không phải màu cuối sau tone mapping.

## 5. Materials và texture

MVP có 6 nhóm: snow, painted wood, bare wood, stone/plaster, pine, emissive glass. Material dùng base color, roughness đơn giản và emissive mask/color; metallic chỉ dành cho chi tiết kim loại khi cần. Không cần normal map riêng cho mọi model.

- Ưu tiên vertex color hoặc palette atlas chung; texture pixel-inspired 32–64 texels/unit cho gỗ/đá, có mipmaps và padding đủ theo mip chain.
- Cửa sổ có emissive mask riêng, không bake glow vào tất cả texture; đèn động là runtime effect.
- Transparent props tách batch; vật thể có tuyết ưu tiên opaque geometry để giảm overdraw.
- Asset procedural dùng seed cố định, không random không kiểm soát. Mỗi family có 3–5 biến thể hình dáng hoặc màu, không nhân bản ngẫu nhiên vô hạn.

## 6. Lighting và atmospheric direction

Mặc định là Blue Hour: trời xanh tím trầm, tuyết đủ sáng để nhìn rõ, vùng quanh cửa sổ/đèn ấm. Moonlight/fill lạnh nhẹ; ánh sáng vàng tập trung ở cửa sổ, lối đi, đèn đường và cây trung tâm. Emissive không tự chiếu sáng vật thể lân cận, dùng local light hoặc light decal để tạo spill.

- Fake contact shadow hoặc baked AO theo asset; ưu tiên shadow blob và directional shadow giới hạn hơn là nhiều shadow maps động.
- Bloom nhẹ ở emissive; không phủ haze quá mạnh. Color grade bảo toàn sắc độ tuyết.
- Fog nhẹ ở vùng xa, không che khu vực tương tác. Không dùng depth of field làm mờ plot khi build.
- Chế độ thấp vẫn giữ màu, glow đơn giản và silhouette; tắt expensive post-processing trước khi cắt hiệu ứng nhận diện.

## 7. Snow — signature effect

Tuyết có 3 lớp rơi: background (nhỏ, thưa), world-space (depth-test, bị nhà che), foreground (ít, kích thước lớn hơn). Mái và mặt đất luôn có tuyết tĩnh. Tuyết động có vận tốc rơi dịu, gió nhiễu low-frequency, màu trắng xanh, bắt ánh đèn ở cự ly gần. Không mô phỏng vật lý tích tụ mỗi hạt trong MVP.

WebGPU compute + storage buffer cập nhật world-space particles; instanced quads hoặc billboards để render. Background/foreground có thể dùng procedural shader để giảm buffer. Không có CPU entity cho từng hạt. Culling hoặc wrap quanh vùng camera. Alpha blending kiểm soát overdraw. Preset ban đầu: low 500–1.000, cozy 2.000–5.000, high 8.000–15.000 hạt tổng ngân sách world-space; profiler quyết định số cuối. Benchmark tách riêng và có giới hạn thời lượng/Stop. Có tùy chọn reduced motion hoặc tắt tuyết động vì accessibility; tuyết trên cảnh vẫn giữ.

## 8. World composition

Central plaza là điểm sáng và hero tree. Các vòng nhà bao quanh theo đường cong nhẹ, không lấp mọi tile; khoảng trống cho tuyết, đường đi và plot cộng đồng. Các cụm nhà nên có nhiều độ cao, roof colors và silhouette khác nhau. Dùng rừng cây/tuyết đá làm rìa tự nhiên; dòng suối, cầu và chợ là landmarks phụ. Plot rỗng được tích hợp như khoảng sân tuyết có bảng gỗ, không biến thành ô debug lớn.

Thứ tự thị giác: hero tree > windows & plaza > houses > paths & props > background. Ảnh chuẩn duyệt composition: 1920×1080, nhìn rõ cây trung tâm và ít nhất 3 căn nhà, không UI. Không đặt mọi nguồn sáng bằng nhau.

## 9. Technical asset budgets

| Family | LOD0 triangle budget / model | Texture |
|---|---:|---|
| Ground tile | 2–32 | palette/shared atlas |
| Small props | 24–800 | palette or 32–64² |
| Pine / trees | 80–1.200 | palette/shared atlas |
| Houses | 400–6.000 | palette or 128–256² |
| Villager | 150–2.000 (long hair, knees — owner request 2026-11-27) | 64–128² |
| Hero tree | 1.500–8.000 | shared or up to 512² |

Budgets raised 2026-11-27 at the owner's request for richer detail, based on measured headroom: Golden Scene at 1920×1080 used ≈1.9 ms GPU per frame on an RTX 4060 Laptop, and the bench lab drew 100k pine instances (15.6M tris) at 132 FPS. Re-measure on low-end hardware before release and add LOD1 where needed. Detail goes into form and silhouette (rounded snow, shingles, trims, cloth), never into noise.

LOD1 target 35–60% triangles when visible size requires it; LOD2 simplified mesh/impostor optional. Geometry budgets include rendered snow shell, decorations accounted separately if instanced. Keep common meshes/materials reusable; no unique 4K textures, no unique shader per asset. Initial shared atlas 1024² or 2048²; mipmap generation and padding required. Standard asset export uncompressed GLB first; proprietary runtime binary deferred unless profiling justifies it. No compressed GLB runtime extensions until decoder is implemented. Use `uint16` indices where valid. Scale/pivot, normals, winding, UVs, bounding boxes, material flags and emissive sockets verified at import. All targets are provisional until measured.

## 10. Full-canvas UI art

UI feels like a small illustrated winter journal: dark navy panels, cream text, warm brass separators, muted cranberry primary action. No glass dashboard dominating screen. Header minimal; build toolbar bottom, details panel only on selection, optional minimap. Ambient Mode hides UI except a subtle recoverable control. Pointer/keyboard focus visible; color not sole status cue. Main labels readable at 14–16 CSS px equivalent, titles 20–32, click/tap targets roughly 44 CSS px. MSDF text on GPU; nonvisual DOM bridge for accessibility, text input, Vietnamese IME and clipboard. Test font atlas with Latin Extended/Vietnamese, diacritics and fallback. Proposed fonts: Fraunces display, Nunito body (OFL). Keep font notices.

## 11. Golden art production and review
Every asset (bpy or procedural) must pass [MODEL_CHECKLIST.md](MODEL_CHECKLIST.md) before review.
Every layout of houses, vignettes and decorations must follow [DECOR_RULES.md](DECOR_RULES.md).


Three visually distinct cottage blockouts, same camera/lighting; select and refine based on actual renders, not triangle counts. Art quality before quantity. No generic cube/cone prototypes as final assets; use handcrafted silhouette, deliberate asymmetry, roof overhang and restrained bevels. Terrain and village composition are authored, with bounded procedural variation. Use [ASSETS.md](ASSETS.md) for production. Golden Scene and cottage require owner approval.

### Art review and acceptance
Rate each dimension 0–10 based on actual images, weighted total = sum(score × weight / 10). 0 absent, 5 recognizable but prototype, 7 coherent production candidate, 8 strong polished, 9 exceptional consistent work, 10 exemplary relative to approved reference. Score is subjective, not an objective TUNIC equivalence test.

| Dimension | Weight | Evidence |
|---|---:|---|
| Silhouette & shape | 20 | Clear at default zoom, distinctive roof/tree shapes |
| Proportion & composition | 15 | Balanced massing, intentional negative space |
| Color & material | 15 | Shared palette, material clarity, no noisy textures |
| Lighting & atmosphere | 20 | Warm/cool contrast, grounded shadows, controlled bloom |
| Artistic identity | 10 | Original handcrafted miniature design |
| In-game readability | 10 | Near/default/far screenshots, placement clear |
| Technical efficiency | 10 | Measured triangles, draw calls, texture budget |

<70 reject; 70–84 refine; 85–89 release candidate if every dimension >=7; >=90 golden candidate if every dimension >=8. Regardless of score reject if hard gate fails. No missing textures, invalid geometry, pivot or scale errors, broken UV/normals, undocumented license, non-reproducible source, failed GLB import or runtime validation. Golden approval is owner-only; Claude documents recommendation. Review lighting/composition separately from asset geometry, record unsupported features honestly. At most three automatic iterations per task; escalate with contact sheet and unresolved differences.

Required evidence: three blockouts for first cottage; canonical orthographic PNG, close-up, wireframe, night render, actual engine screenshots, asset manifest, generator command and version, measured statistics, reviewer notes and actionable changes. No screenshot of a design mockup as proof of implementation.
