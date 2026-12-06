# 校招短视频编导作品集（Cloudflare Workers 隐私保护版）

融合了 **PR #1 全面性能优化**（自托管字体 + WebP 图片 + FastStart 视频压缩 + 渲染减负）与 **Cloudflare Workers + KV 服务端鉴权（方案 B）**。

## 架构与隐私保护说明

- `public/`：公开静态网站（已完全脱敏，不含任何真实姓名、院校、手机号、邮箱、私密照片、生活视频或密文）。
- `worker/index.js`：Cloudflare Worker 边缘鉴权服务：
  - `POST /api/unlock`：使用常量时间 SHA-256 比对验证口令，签发 `HttpOnly` 会话 Cookie；
  - `POST /api/logout`：清除 Cookie，重新锁定为脱敏视图；
  - `GET /api/private/profile`：验证 Cookie 后从 Cloudflare KV 返回完整资料（未授权返回 `401`）；
  - `GET /api/private/asset/:id`：验证 Cookie 后流式返回私密照片、视频或简历 PDF（未授权返回 `403`）。
- `private-source/`：本地原始私密资料与照片（已在 `.gitignore` 排除，绝不提交到仓库）。

## 使用方式

- **公开访问（默认脱敏版）**：`https://www.lqy-photo.top/`
- **HR 免密直达链接（完整版）**：`https://www.lqy-photo.top/#key=你的访问口令`

### 更换访问口令（无需改代码）
在 Cloudflare Dashboard → **Workers & Pages** → **lqy-portfolio** → **Settings** → **Variables and Secrets** 中修改 `ACCESS_KEYS` 即可立即生效（支持用英文逗号 `,` 分隔多个口令，方便按不同公司发放与作废）。

### 更新私密照片、资料或上传简历 PDF
1. 编辑本地 `private-source/private-data.json`，或将简历放入 `private-source/resume.pdf`。
2. 执行同步脚本上传至 Cloudflare KV：
   ```bash
   CLOUDFLARE_API_TOKEN="你的Token" python3 scripts/sync_private_kv.py
   ```

## 本地预览（公开脱敏前端）

```bash
python3 -m http.server 4173 --directory public
```
