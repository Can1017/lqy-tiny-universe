#!/usr/bin/env python3
"""
将本地 private-source/private-data.json 与私密图片/视频/简历同步上传到 Cloudflare KV。
零第三方依赖，仅需设置环境变量 CLOUDFLARE_API_TOKEN（具有 Workers KV Storage: Edit 权限）。

用法：
  CLOUDFLARE_API_TOKEN="你的token" python3 scripts/sync_private_kv.py
"""

import json
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ACCOUNT_ID = "45eac61bace857585dbde625f521bc29"
KV_NAMESPACE_ID = "04b2782d4b034fe1842f85fe599077c8"
ROOT = Path(__file__).resolve().parent.parent
SOURCE_JSON = ROOT / "private-source" / "private-data.json"


def put_kv(token: str, key: str, value: bytes, metadata: dict | None = None) -> None:
    url = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/storage/kv/namespaces/{KV_NAMESPACE_ID}/values/{urllib.parse.quote(key, safe='')}"
    if metadata:
        boundary = "----PortfolioKVBoundary7MA4YWxkTrZu0gW"
        parts = [
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="metadata"\r\n'
            f"Content-Type: application/json\r\n\r\n"
            f"{json.dumps(metadata, ensure_ascii=False)}\r\n".encode("utf-8"),
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="value"; filename="{key}"\r\n'
            f"Content-Type: application/octet-stream\r\n\r\n".encode("utf-8")
            + value
            + b"\r\n",
            f"--{boundary}--\r\n".encode("utf-8"),
        ]
        body = b"".join(parts)
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        }
    else:
        body = value
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=utf-8",
        }
    req = urllib.request.Request(url, data=body, headers=headers, method="PUT")
    with urllib.request.urlopen(req, timeout=180) as resp:
        res = json.loads(resp.read().decode("utf-8"))
        if not res.get("success"):
            raise RuntimeError(f"KV put failed for {key}: {res}")


def main() -> None:
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not token:
        print('请设置环境变量：CLOUDFLARE_API_TOKEN="你的token" python3 scripts/sync_private_kv.py', file=sys.stderr)
        sys.exit(1)

    raw = json.loads(SOURCE_JSON.read_text(encoding="utf-8"))
    kv_assets = raw.get("kvAssets", {})
    runtime_assets = {}

    for asset_id, spec in kv_assets.items():
        src = ROOT / spec["source"]
        if not src.exists():
            print(f"  [SKIP] 未找到文件：{src}")
            continue
        blob = src.read_bytes()
        meta = {"mime": spec["mime"]}
        if spec.get("filename"):
            meta["filename"] = spec["filename"]
        put_kv(token, f"asset:{asset_id}", blob, metadata=meta)
        runtime_assets[asset_id] = f"/api/private/asset/{asset_id}"
        print(f"  [OK] 上传 KV asset:{asset_id:18s} ({len(blob) // 1024} KB, {spec['mime']})")

    # 如果本地放了 private-source/resume.pdf，也自动上传并挂到 contact.resumeUrl
    resume_pdf = ROOT / "private-source" / "resume.pdf"
    profile_payload = {k: v for k, v in raw.items() if k != "kvAssets"}
    profile_payload["assets"] = runtime_assets
    if resume_pdf.exists():
        pdf_bytes = resume_pdf.read_bytes()
        put_kv(token, "asset:resume", pdf_bytes, metadata={"mime": "application/pdf", "filename": "resume.pdf"})
        profile_payload.setdefault("contact", {})["resumeUrl"] = "/api/private/asset/resume"
        print(f"  [OK] 上传 KV asset:resume             ({len(pdf_bytes) // 1024} KB, application/pdf)")

    profile_bytes = json.dumps(profile_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    put_kv(token, "profile", profile_bytes)
    print(f"  [OK] 上传 KV profile                  ({len(profile_bytes)} B)")
    print("\n全部私密数据已同步至 Cloudflare KV！")


if __name__ == "__main__":
    main()
