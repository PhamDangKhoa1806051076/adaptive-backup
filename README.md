# Nền tảng học tập tích hợp AI

> **Bản lưu trữ dự án nhóm (Archived)** từ repo gốc [`HDangCoconut/adaptive`](https://github.com/HDangCoconut/adaptive). Toàn bộ nhánh, tag và lịch sử commit gốc được giữ nguyên.
>
> **Thành viên đóng góp** *(thống kê nhánh `main`, tổng 165 commit)*:
> - **Nguyễn Hải Đăng** (`@HDangCoconut`) — **88 commit** (55 commit code, 33 merge PR): khởi tạo dự án v1 & schema database v2 (26 bảng), dữ liệu chuẩn TOEIC/SQL, hàng đợi & worker AI đa máy Ollama (`behavior-v7`), định hướng đa môn Ma trận Gần – Xa (`/dinh-huong`), gia sư AI RAG + stream SSE (`/tutor`), thiết kế giao diện Liquid Glass.
> - **Phạm Đăng Khoa** (`@PhamDangKhoa1806051076`) — **32 commit** (26 commit code, 6 merge PR): thu thập hành vi & khung AI v2 ban đầu, trang Hành vi học tập (`/hanh-vi`), tư vấn học phí & hỗ trợ tài chính (`/tu-van`, `advising/finance.py`), trọn bộ module tuyển sinh công khai (`/tuyen-sinh`, `admissions/`), sửa lỗi hậu kiểm/tìm kiếm qua test tay và thiết kế lại giao diện phẳng cho `/tuyen-sinh` và Dashboard.
> - **Hỗ trợ bằng AI** (`Claude`, `noreply@anthropic.com`) — **45 commit** (42 commit code, 3 merge): hỗ trợ đánh giá năng lực (`mastery-v1..v8`), lộ trình học (`/lo-trinh`), bộ tính học vụ nền (`advising/calc.py`), phân loại & trả lời an toàn khủng hoảng (`/support`, `/ho-tro`), bộ tình huống chấm tự động và các bản vá kỹ thuật.

Nền tảng học trực tuyến có khóa học, bài giảng, bài tập và bài kiểm tra, lấy một LLM chạy local
làm trung tâm cho ba phần AI: phân tích hành vi học, dự đoán năng lực và cá nhân hóa lộ trình.
Hiện có hai khóa mô phỏng: TOEIC (ngữ pháp Part 5) và SQL cơ bản. Mô hình nội dung dùng chung cho mọi môn.

> Nhánh `version2` đang xây lại theo hướng AI làm chủ đạo. Database đã chuyển sang bản mới
> (26 bảng); backend tạm chỉ còn đăng nhập và đọc nội dung khóa học. Giao diện cũ chưa chạy với
> backend mới, sẽ làm lại.

## Cấu trúc

- `backend/`: FastAPI, SQLAlchemy, Alembic, PostgreSQL. Code xếp theo module trong `app/modules/`, migrations ở `migrations/`, script seed ở `scripts/`, kiểm thử ở `tests/`.
- `frontend/`: React, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, axios (xem thêm `frontend/README.md`).
- `data/courses/`: nội dung khóa học dạng JSON + markdown, mỗi khóa một thư mục (`toeic/`, `sql/`; xem `data/courses/README.md`).
- `notebooks/`: phân tích số liệu thực nghiệm (hiện chưa có notebook, chỉ có `.gitkeep`).
- `docs/`: thiết kế, từ điển dữ liệu, hướng dẫn chạy (hiện chưa có tài liệu, chỉ có `.gitkeep`).
- `.github/workflows/`: pipeline CI GitHub Actions (`ci.yml`).

## Trạng thái

- **Backend**: `/health`, xác thực JWT (`/auth`), đọc nội dung khóa học (`/courses`, `/courses/{id}`, `/lessons/{id}`). Database bản v2: 26 bảng trong 5 nhóm (người dùng, nội dung, kho tri thức, hoạt động, kết quả AI), migration nền `0001_v2_base` và các migration nhỏ tới `0009_support_requests`. Script `scripts/seed.py` nạp các khóa trong `data/courses/` và tài khoản mẫu; `scripts/reset_db.py` xoá sạch database rồi tạo lại và nạp.
  - Thu thập hành vi: mục tiêu (`/courses/{id}/goal`), sự kiện và tiến độ bài học (`/lessons/{id}/events`, `/lessons/{id}/progress`), phiên làm bài (`/practice/sessions`: mở phiên, trả lời, ghi thao tác, nộp/bỏ dở; trả lời dưới 3 giây bị đánh dấu đoán mò). Học viên tự được ghi danh khi bắt đầu học một khóa.
  - Hồ sơ người học (`/profile?course_id=`, giảng viên xem qua `/courses/{id}/learners/{user_id}/profile`): số liệu đã tính sẵn để AI đọc ở bước sau. Script `scripts/simulate_learners.py` tạo 11 học viên mẫu với các kiểu học khác nhau.
  - Khung gọi AI (LLM chạy local qua Ollama, mặc định `qwen3:4b-instruct`, gọi được Ollama ở nhiều máy, model riêng theo việc): mỗi lần gọi ghi một dòng `ai_runs`, chạy nền trong backend, kết quả được code kiểm lại (đúng mẫu JSON, bằng chứng là chỉ số có thật, không bịa số), sai thì cho AI sửa tối đa 2 lần, vẫn sai thì giữ kết quả cũ. Việc đầu tiên: phân tích hành vi sau mỗi phiên (code so chỉ số với mức tham khảo thành các tín hiệu kèm ngữ cảnh; AI giữ hoặc bác từng tín hiệu, nêu nguyên nhân có thể, ảnh hưởng và gợi ý; nghỉ học lâu do code tính lúc mở trang). API: `GET /insights/behavior?course_id=`, `POST /insights/behavior/refresh`, `PATCH /insights/behavior/{id}/feedback`, giảng viên: `GET /courses/{id}/insights/behavior/attention`. Quy ước nghiệp vụ ở `docs/behavior_spec.md`. `AI_PROVIDER=fake` chạy với AI giả khi không có Ollama.
  - Đánh giá năng lực sau mỗi phiên nộp bài: code tính mức tham khảo của từng kỹ năng theo tỉ lệ đúng và một khoảng dự đoán % câu đúng cho phiên tới theo thống kê; AI chọn mức (lệch tối đa một bậc khi có xu hướng), kiểu lỗi chính, khoảng dự đoán nằm trong khoảng của code và giải thích. Khi nộp phiên kế tiếp, kết quả thật được ghi lại để so với dự đoán (`/insights/mastery?course_id=`, `POST /insights/mastery/refresh`, giảng viên: `GET /courses/{id}/learners/{user_id}/insights/mastery`).
  - Gia sư trò chuyện (`/tutor`): hỏi đáp nhiều lượt, trả lời stream từng chữ (Server-Sent Events) và lưu lịch sử, theo bài (tab "Hỏi gia sư AI" ở trang bài học) hoặc theo mục tiêu (khung chat ở `/dinh-huong`). Mỗi câu hỏi tìm đoạn liên quan trong kho tri thức (bài giảng cắt theo mục và lời giải bài tập; tìm lai từ khóa + vector bge-m3, gộp bằng RRF, luôn lọc theo khóa), ghép với hồ sơ người học (mức nắm vững AI đánh giá, câu sai gần đây, hoặc dữ kiện vòng Gần – Xa) và 6 tin gần nhất. Câu trả lời ghi số nguồn [n]; code hậu kiểm số nguồn và mã môn có thật, mỗi lượt ghi một dòng `ai_runs` (task `tutor`). API: `POST /tutor/chat`, `GET`/`DELETE /tutor/messages`. Dựng kho tri thức: `python -m scripts.build_knowledge`.
  - Tư vấn học vụ (`/advising`, trang `/tu-van`): sinh viên nhập bảng điểm (mỗi lần học một dòng, học lại/cải thiện là dòng mới ở học kỳ sau); code tính GPA tích lũy (lấy điểm cao nhất), xếp loại, môn nợ và các môn bị chặn theo tiên quyết, gợi ý môn nên cải thiện theo mức tăng GPA, cảnh báo học tập theo ngưỡng quy chế, môn đăng ký được ngay mục "Thử tính" (học lại được X điểm thì GPA thành bao nhiêu, muốn ra trường loại Giỏi cần trung bình bao nhiêu) và mục "Học phí & hỗ trợ tài chính" (`GET /advising/finance`: học phí ước tính 2 phương án kỳ tới tiết kiệm/đủ tải, số kỳ tới tốt nghiệp, xét học bổng mẫu; đơn giá trong `data/advising/finance.json`). Cố vấn học vụ AI dùng chung đường chat của gia sư (`POST /tutor/chat` với `scope=advising`): tìm trong kho quy chế, hồ sơ là các con số code đã tính, hậu kiểm báo số GPA không có trong số liệu. Quy tắc, chương trình đào tạo và quy chế là dữ liệu MẪU theo Thông tư 08/2021/TT-BGDĐT trong `data/advising/` (xem README ở đó), sửa file là đổi theo trường. Tài khoản demo: `python -m scripts.demo_advising` (demo-nomon, demo-caithien, demo-thieutien, mật khẩu demo12345).
  - Phân loại và chuyển cán bộ (`/support`): mỗi câu hỏi ở chat cố vấn và chat tuyển sinh được gán chủ đề (học vụ, tài chính, tuyển sinh, tâm lý, khác) bằng từ khóa có dấu/không dấu (`app/modules/support/triage.py`), hiện nhãn trên câu trả lời. Câu có dấu hiệu muốn tự làm hại bản thân thì KHÔNG hỏi model: trả lời cố định kèm 115 và đường dây hỗ trợ trong `data/support/helplines.json` (có nguồn, kiểm lại định kỳ). Nút "Nhờ cán bộ hỗ trợ" gửi câu hỏi kèm vài tin chat (`POST /support/requests`; trang tuyển sinh không đăng nhập dùng `POST /support/public`, bắt buộc tên + liên lạc, 5 lần/giờ/IP); sinh viên xem trạng thái ở mục "Yêu cầu hỗ trợ của tôi"; giảng viên/quản trị xử lý ở trang `/ho-tro` (`GET`/`PATCH /support/requests`), yêu cầu khủng hoảng chưa xong luôn ở đầu.
  - Bộ tình huống tư vấn mẫu và chấm tự động: 25 tình huống (nợ môn, cảnh báo, cải thiện điểm, thiếu tiền, học bổng, vay vốn, áp lực, khủng hoảng, tuyển sinh, gõ không dấu) trong `data/advising/eval_cases.json`; `python -m scripts.eval_advising` chạy đúng đường chat thật với các tài khoản demo và chấm phân loại, đủ ý bắt buộc, không hứa chắc, hậu kiểm sạch, trích nguồn (`--triage-only` chỉ chấm bộ phân loại, `--json` ghi kèm câu trả lời).
- **Frontend**: giao diện luma (thanh chức năng bên trái thu gọn/mở rộng được): đăng nhập, tạo tài khoản, dashboard; trang Thư viện học liệu (`/thu-vien`) dạng sơ đồ cây khóa → chương → bài học & bài tập; trang Bài học (`/bai-hoc/:id`) ghi hành vi xem video, rời tab, treo màn hình, hoàn thành bài và mở bài tập theo bài; trang Luyện tập (`/luyen-tap`, `/luyen-tap/:sessionId`) hỗ trợ luyện theo kỹ năng và bài tập trong bài, thu gọn cả hai thanh bên, đồng hồ chủ động từng câu, đếm đổi đáp án, nhắc đoán mò, gợi ý theo kỹ năng, lời giải chi tiết từng phương án, bảo vệ phiên đang dở và màn hình tổng kết/xem lại. Trang Hành vi học tập (`/hanh-vi`): nhận xét của AI kèm nguyên nhân có thể, ảnh hưởng, gợi ý và số liệu dẫn chứng; nút "Đúng với mình" / "Chưa đúng" (kèm lý do, AI đọc ở lần phân tích sau); cảnh báo nghỉ học lâu, thay đổi so với tuần trước, tín hiệu AI đã xem nhưng bác; nút phân tích lại, số liệu hệ thống ghi nhận và các phiên làm bài gần đây. Trang Năng lực (`/nang-luc`): mức từng kỹ năng kèm lý do, dự đoán phiên tới và lịch sử dự đoán so với kết quả thật.
- **CI**: chưa bật.

## Yêu cầu môi trường

- **Python 3.14** (đồng bộ với `.venv` và CI; `backend/pyproject.toml` khai báo tối thiểu `>=3.12`)
- **Node.js 22** và `npm` (đồng bộ với CI; `frontend/README.md` hỗ trợ Node.js `20.19+` hoặc `22.12+`)
- **PostgreSQL** (CI sử dụng `postgres:16`)
- **Ollama** để chạy AI local (máy có hoặc không có card rời đều được, xem mục 3). Chưa cài thì đặt `AI_PROVIDER=fake` trong `backend/.env` để dùng AI giả

## Cách chạy từ đầu

> Chuẩn bị máy demo nhanh (dữ liệu, 5 tài khoản demo, chạy sẵn mọi kết quả AI bằng một lệnh
> `python -m scripts.demo_prepare`): xem [docs/tracks_demo.md](docs/tracks_demo.md).

**Đã cài từ trước, vừa pull code mới** (vd bản có gia sư AI): trong `backend/` (đã kích hoạt `.venv`)

```bash
alembic upgrade head            # thêm bảng / cột mới (0006 gia sư, 0007 tư vấn học vụ, 0008 tuyển sinh, 0009 yêu cầu hỗ trợ)
python -m scripts.setup_ai      # kiểm tra Ollama, tự tải model chat và bge-m3 nếu thiếu
uvicorn app.main:app --reload   # backend tự dựng kho tri thức cho gia sư khi khởi động
```

Phần tư vấn (học vụ, tài chính, tuyển sinh, nhờ cán bộ) cần thêm, cũng trong `backend/`:

```bash
python -m scripts.build_knowledge --no-embed   # nạp quy chế + tài liệu tuyển sinh vào kho tri thức (bỏ --no-embed nếu đã có bge-m3)
python -m scripts.demo_advising                # demo-nomon, demo-caithien, demo-thieutien, demo-canbo (mk demo12345)
python -m scripts.eval_advising --triage-only  # (tuỳ chọn) chấm nhanh bộ phân loại; bỏ --triage-only để chấm bằng AI
```

Thử ở `/tu-van` (sinh viên), `/tuyen-sinh` (không cần đăng nhập), `/ho-tro` (đăng nhập demo-canbo).

Máy chưa chạy được model chat thì đặt `AI_PROVIDER=fake` trong `backend/.env`: gia sư trả lời
giả nhưng vẫn tìm đoạn trích thật bằng bge-m3. Lần đầu backend nhúng khoảng 1000 đoạn (máy chỉ có
CPU khoảng 10 phút, máy có card khoảng một phút), trong lúc đó gia sư vẫn trả lời được; log backend
in "Gia sư AI: kho tri thức xong" khi hoàn tất. Frontend không có thư viện mới, chỉ cần `npm run dev`.

### 1. Tạo database PostgreSQL

Tạo user và 2 database `edu_dev` (cho ứng dụng và migration) và `edu_test` (cho `pytest`, bắt buộc khác `edu_dev`), khớp với cấu hình mẫu trong `backend/.env.example`:

```bash
psql -U postgres -c "CREATE USER edu_app WITH PASSWORD 'change-me';"
psql -U postgres -c "CREATE DATABASE edu_dev OWNER edu_app;"
psql -U postgres -c "CREATE DATABASE edu_test OWNER edu_app;"
```

> Thay `'change-me'` bằng mật khẩu của bạn và cập nhật tương ứng trong `backend/.env` ở bước dưới.

### 2. Chạy Backend

```bash
cd backend
python3.14 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
cp .env.example .env
```

Mở `backend/.env` và cập nhật:
- `DATABASE_URL`: chuỗi kết nối tới `edu_dev` (ví dụ `postgresql+psycopg://edu_app:<mat-khau>@localhost:5432/edu_dev`)
- `TEST_DATABASE_URL`: chuỗi kết nối tới `edu_test` (ví dụ `postgresql+psycopg://edu_app:<mat-khau>@localhost:5432/edu_test`)
- `JWT_SECRET`: chuỗi bí mật tối thiểu 32 ký tự (có thể tạo bằng `python -c "import secrets; print(secrets.token_urlsafe(32))"`)

Sau đó tạo bảng, nạp dữ liệu và khởi động API server:

```bash
alembic upgrade head
python -m scripts.seed
uvicorn app.main:app --reload
```

Database đang chứa dữ liệu của bản cũ (migration cũ) thì xoá sạch và nạp lại bằng một lệnh. Lệnh xoá
mọi bảng của `edu_dev`, kể cả tài khoản, và không hoàn tác được:

```bash
python -m scripts.reset_db --yes
```

Tài khoản mẫu sau khi nạp: giảng viên `giangvien@example.com` / `giangvien123`, học viên
`hocvien@example.com` / `hocvien123` (cả hai đã ghi danh vào mọi khóa).

Tạo học viên mẫu có dữ liệu học 2–3 tuần (đoán mò, hay bỏ dở, học dồn, hay tua video, sai khái niệm, tiến bộ nhanh…),
mật khẩu `sim12345`; `--dump` ghi hồ sơ từng người ra file JSON để làm bộ ca thử cho AI:

```bash
python -m scripts.simulate_learners --dump ../data/sim_profiles
```

Chấm AI trên 11 học viên mẫu (cần Ollama đang chạy và đã tải model; tắt backend trước khi chấm).
`--task behavior` (mặc định) chấm phân tích hành vi, `--task mastery` chấm đánh giá năng lực.
Mỗi lần chấm một model, cùng seed và cùng ngưỡng đạt cho mọi máy; bảng kết quả và kết luận
ĐẠT/CHƯA ĐẠT in ra màn hình, bản chi tiết (kèm model, máy, thông số) ghi vào `data/ai_eval/`:

```bash
python -m scripts.eval_ai                      # model đang dùng (mặc định qwen3:4b-instruct)
python -m scripts.eval_ai --task mastery       # chấm đánh giá năng lực + dự đoán
python -m scripts.eval_ai --model gemma3:4b    # chấm model khác
python -m scripts.eval_ai --host may_ban       # chạy trên máy khác trong AI_HOSTS
```

Thêm 3 ca biên (cùng chỉ số, khác ngữ cảnh) và so AI với cách chỉ dùng luật:

```bash
python -m scripts.simulate_learners --edge
python -m scripts.eval_ai --edge --compare-rules --repeat 3
```

API mặc định chạy tại `http://localhost:8000` (Swagger UI tại `http://localhost:8000/docs`, kiểm tra trạng thái tại `http://localhost:8000/health`).

### 3. Cài Ollama (AI chạy local)

Backend gọi model qua HTTP API của Ollama (`/api/chat`, `/api/embed`; mặc định
`http://127.0.0.1:11434`). Cách cài giống nhau trên mọi máy: Ollama tự dùng card NVIDIA nếu có,
không có thì chạy bằng CPU. Mọi thông số chạy model nằm trong code và `backend/.env` (không dùng
Modelfile); phần khác nhau giữa các máy chỉ là vài dòng trong `.env` của từng người.

1. Cài Ollama:
   - Linux: `curl -fsSL https://ollama.com/install.sh | sh`. Máy có card NVIDIA cần có driver
     trước (kiểm tra bằng `nvidia-smi`).
   - Windows, macOS: tải ở https://ollama.com/download.
2. Kiểm tra, tải model và đo tốc độ (trong `backend/`, đã kích hoạt `.venv`):

   ```bash
   python -m scripts.setup_ai                    # model trong AI_MODEL (mặc định qwen3:4b-instruct)
   python -m scripts.setup_ai --model gemma3:4b  # thử model khác
   ```

   Script liệt kê các máy Ollama đang bật, tự tải model nếu thiếu, gọi thử với đúng thông số backend
   dùng, báo model chạy trên card hay CPU, ước thời gian một lần phân tích hành vi, rồi in các dòng
   nên ghi vào `backend/.env` (vd `AI_TIMEOUT_SEC`, `AI_NUM_THREAD` cho máy chỉ có CPU). Cuối cùng
   kiểm tra model embedding của gia sư (`bge-m3`, ~1,2 GB), thiếu thì tải và ước thời gian dựng kho.

Các biến thường chỉnh (đầy đủ trong `backend/.env.example`, mặc định ở `app/core/config.py`):

| Biến | Mặc định | Dùng khi |
|---|---|---|
| `AI_MODEL` | `qwen3:4b-instruct` | Đổi model cho mọi việc AI |
| `AI_TASK_MODELS` | `{}` | Model riêng theo việc, vd `{"explain": "gemma3:4b"}`. Máy yếu nên để trống |
| `AI_NUM_CTX` | `8192` | Độ dài ngữ cảnh; prompt phân tích hành vi khoảng 3 nghìn token |
| `AI_NUM_THREAD` | Ollama tự chọn | Máy chỉ CPU: số nhân thật (vd 4) |
| `AI_TIMEOUT_SEC` | `300` | Máy chỉ CPU thường cần lâu hơn, theo gợi ý của `setup_ai` |
| `AI_THINK` | không gửi | Model có chế độ suy nghĩ (vd `qwen3.5`): đặt `false` để tắt |
| `AI_EMBED_MODEL` | `bge-m3` | Model tạo vector cho kho tri thức (RAG), tải bằng `ollama pull bge-m3` |
| `AI_EMBED_PROVIDER` | `ollama` | Tách khỏi `AI_PROVIDER`: máy yếu để `AI_PROVIDER=fake` mà vẫn tìm bằng vector thật. `off`: chỉ tìm theo từ khóa |
| `TUTOR_TOP_K`, `TUTOR_HISTORY_TURNS` | `4`, `6` | Số đoạn trích và số tin cũ đưa vào mỗi câu hỏi của gia sư |
| `TUTOR_NUM_PREDICT` | `768` | Giới hạn token mỗi câu trả lời của gia sư |

**Kho tri thức cho gia sư**: backend tự đồng bộ với bài giảng và nhúng đoạn mới mỗi lần khởi động
(`TUTOR_AUTO_INDEX=false` để tắt), chỉ nhúng đoạn mới hoặc đã đổi. Chạy tay khi cần xem tiến độ:
`python -m scripts.build_knowledge` (`--course sql` cho một khóa, `--no-embed` để chỉ tìm theo từ
khóa). Thiếu bge-m3 hoặc Ollama tắt thì gia sư vẫn trả lời nhưng chỉ tìm đoạn trích theo từ khóa.
Đo chất lượng tìm kiếm: `python -m scripts.eval_retrieval` (18 câu hỏi SQL, trúng top-4: từ khóa
72%, vector 83%, lai 89%).

**Dùng Ollama ở máy khác** (máy bạn có card, khi máy mình yếu):

1. Máy host cho Ollama nghe trên mạng: `sudo systemctl edit ollama`, thêm
   `Environment="OLLAMA_HOST=0.0.0.0:11434"` dưới `[Service]`, rồi `sudo systemctl restart ollama`.
   Chỉ mở cổng cho mạng nội bộ (vd `sudo ufw allow from 192.168.0.0/16 to any port 11434`).
   Ollama không có mật khẩu: **không mở cổng 11434 ra internet**.
2. Máy mình thêm vào `backend/.env`: `AI_HOSTS={"may_ban": "http://<IP máy host>:11434"}`.
   Backend thử `OLLAMA_URL` trước rồi tới các máy trong `AI_HOSTS`; máy tắt hoặc chưa có model thì
   bỏ qua. Muốn ưu tiên máy bạn, đặt luôn `OLLAMA_URL` là địa chỉ máy đó. Mỗi lần gọi ghi tên máy
   đã trả lời vào `ai_runs.output.host`.
3. Chung wifi là gọi được, trừ wifi trường hoặc quán (thường chặn các máy thấy nhau). IP trong wifi
   hay đổi; dùng [Tailscale](https://tailscale.com) thì mỗi máy có IP cố định và gọi được cả khi
   không cùng mạng.

### 4. Chạy Frontend

Mở terminal mới tại thư mục gốc repository:

```bash
cd frontend
npm ci
cp .env.example .env
npm run dev
```

Mặc định `frontend/.env.example` trỏ `VITE_API_URL=http://localhost:8000` và dev server chạy tại `http://localhost:5173` (đã nằm trong `CORS_ORIGINS` mặc định của backend).

### 5. Kiểm tra nhanh

**Backend** (trong thư mục `backend/`, đã kích hoạt `.venv` và có PostgreSQL đang chạy với cả `edu_dev` và `edu_test`):

```bash
cd backend
ruff check .
ruff format --check .
pytest -q
```

**Frontend** (trong thư mục `frontend/`):

```bash
cd frontend
npm run lint
npm run build
```
