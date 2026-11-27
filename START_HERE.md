# Bắt đầu triển khai

Gói này thay thế starter cũ **nếu repository mới chưa có implementation**. Nếu đã có code hoặc artwork, không ghi đè toàn bộ: tạo branch, đối chiếu docs và hợp nhất thay đổi có kiểm soát.

1. Giải nén, mở terminal tại thư mục `december-together`.
2. Đọc [PRODUCT](docs/PRODUCT.md), [STUDIO](docs/STUDIO.md) và [ART_REFERENCES](docs/ART_REFERENCES.md). Cài Blender, Git, Node LTS, Claude Code, Codex CLI, uv theo tài liệu chính thức. Dùng đăng nhập hiện tại; không bật API billing.
3. Thiết lập Blender MCP, Codex MCP, Playwright theo STUDIO; cấu hình ví dụ trong `config/` chưa hoạt động tự động. Kiểm tra công cụ thực tế.
4. Chạy `git init -b main` (chỉ nếu repo chưa tồn tại), `git add .`, `git commit -m "docs: initialize lean December Together studio"`.
5. Chạy `claude` và gửi prompt trong [BOOTSTRAP.md](BOOTSTRAP.md). Claude audit, kiểm tra MCP rồi triển khai backlog; không chỉ viết thêm plan.
6. Chỉ sau khi duyệt golden cottage và Golden Scene, mở rộng làng. Xem [RELEASE](docs/RELEASE.md) để push GitHub và triển khai Pages sau khi build có thật.

**Không có ứng dụng chạy sẵn trong ZIP.** Claude/Codex sẽ tạo TypeScript/Vite source, shader, model Blender và audio theo backlog. Không chạy `npm install` trước khi có package.json. Các điểm số art, benchmark và mục tiêu FPS chưa được xác minh. Các URL hình ảnh được chuyển từ buổi thảo luận, chưa kiểm tra lại trong lần đóng gói này.
