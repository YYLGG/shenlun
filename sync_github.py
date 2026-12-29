#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
每日同步：把沙箱最新的整站文件镜像到 GitHub 仓库 YYLGG/shenlun（GitHub Pages 源）。

v2 改造要点（2026-12-29）：
  1) 优先走 git 批量提交：一次 commit 推送全部变化文件，只触发一次 Pages 构建。
     旧版走 Contents API 逐文件提交，几十个文件 = 几十次 commit，Pages 构建互相排队、
     极易出现 errored，且漏传 PDF（导致网页「下载 PDF」404）。
  2) 文件清单包含 今日推送_*.html 与 今日推送_*.pdf（PDF 缺一份就补一份）。
  3) git 通道不可用时，自动回退到 Contents API 逐文件通道（保留原逻辑）。
  4) 任何文件缺失都会在日志里点名，不静默。

令牌来源优先级：环境变量 GITHUB_TOKEN > 私有目录 token 文件 > 连接器脚本。
"""
import os, sys, json, base64, hashlib, subprocess, time, shutil
import urllib.request, urllib.error
from urllib.parse import quote
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime

OWNER = "YYLGG"
REPO = "shenlun"
BRANCH = "main"
SRC = os.path.dirname(os.path.abspath(__file__))
TOKEN_SCRIPT = "/root/.codebuddy/skills/github-connector/scripts/get_token.sh"
DEFAULT_PRIVATE_DIR = "/workspace/juanguan-private" if os.path.isdir("/workspace/juanguan-private") else os.path.join(os.path.expanduser("~"), ".shenlun-private")
PRIVATE_DIR = os.environ.get("SHENLUN_PRIVATE_DIR") or DEFAULT_PRIVATE_DIR
TOKEN_FILE = os.path.join(PRIVATE_DIR, "github_token.txt")
STATE_FILE = os.path.join(PRIVATE_DIR, "sync_state.json")      # Contents API 通道用
REPO_CACHE = os.path.join(PRIVATE_DIR, "sync-repo")            # git 通道本地缓存
API = f"https://api.github.com/repos/{OWNER}/{REPO}/contents"
TREE_API = f"https://api.github.com/repos/{OWNER}/{REPO}/git/trees/{BRANCH}?recursive=1"

CORE = ["index.html", "app.js", "style.css", "data.js", "push_archive.js",
        "gen_daily.js", "update_policy.js", "fetch_official.js", "verify_online.js",
        "build_offline.js", "sync_github.py", "sync_github.sh",
        "入库日期.json", "官网抓取台账.json", "官网抓取台账.js"]
PUSH_HTML = sorted(f for f in os.listdir(SRC) if f.startswith("今日推送_") and f.endswith(".html"))
PUSH_PDF = sorted(f for f in os.listdir(SRC) if f.startswith("今日推送_") and f.endswith(".pdf"))
FILES = CORE + PUSH_HTML + PUSH_PDF
MAX_WORKERS = 6


def get_token():
    t = os.environ.get("GITHUB_TOKEN", "").strip()
    if t:
        return t
    if os.path.exists(TOKEN_FILE):
        try:
            with open(TOKEN_FILE, "r", encoding="utf-8") as f:
                t = f.read().strip()
            if t:
                return t
        except Exception:
            pass
    if os.path.exists(TOKEN_SCRIPT):
        script = f'source "{TOKEN_SCRIPT}" github >/dev/null 2>&1; printf "%s" "$GITHUB_TOKEN"'
        try:
            return subprocess.run(["bash", "-c", script], capture_output=True, text=True, timeout=60).stdout.strip()
        except Exception:
            pass
    return ""


def mask(text, token):
    return str(text).replace(token, "***") if token else str(text)


def run(cmd, cwd=None, token="", timeout=600):
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    out = mask((p.stdout or "") + (p.stderr or ""), token).strip()
    return p.returncode, out


# --------------------------------------------------------------------------
# 通道一：git 批量提交（首选）
# --------------------------------------------------------------------------
def git_sync(token, names, msg):
    os.makedirs(PRIVATE_DIR, exist_ok=True)
    url = f"https://x-access-token:{token}@github.com/{OWNER}/{REPO}.git"
    fresh = not os.path.isdir(os.path.join(REPO_CACHE, ".git"))
    if fresh:
        code, out = run(["git", "clone", "--depth=1", "--branch", BRANCH, url, REPO_CACHE], token=token)
        if code != 0:
            return False, f"clone 失败: {out[-300:]}"
    else:
        run(["git", "remote", "set-url", "origin", url], cwd=REPO_CACHE, token=token)
        code, out = run(["git", "fetch", "--depth=1", "origin", BRANCH], cwd=REPO_CACHE, token=token, timeout=600)
        if code != 0:
            # 缓存损坏则重新克隆
            shutil.rmtree(REPO_CACHE, ignore_errors=True)
            code, out = run(["git", "clone", "--depth=1", "--branch", BRANCH, url, REPO_CACHE], token=token)
            if code != 0:
                return False, f"重新 clone 失败: {out[-300:]}"
        else:
            run(["git", "reset", "--hard", "FETCH_HEAD"], cwd=REPO_CACHE, token=token)

    run(["git", "config", "core.quotepath", "false"], cwd=REPO_CACHE, token=token)
    run(["git", "config", "user.name", "shenlun-sync"], cwd=REPO_CACHE, token=token)
    run(["git", "config", "user.email", "shenlun-sync@users.noreply.github.com"], cwd=REPO_CACHE, token=token)

    copied, missing = 0, []
    for name in names:
        src = os.path.join(SRC, name)
        if not os.path.isfile(src):
            missing.append(name)
            continue
        dst = os.path.join(REPO_CACHE, name)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        # 大小相同且 mtime 相同则跳过复制，减少 IO
        try:
            if os.path.getsize(src) == os.path.getsize(dst) and abs(os.path.getmtime(src) - os.path.getmtime(dst)) < 1:
                continue
        except OSError:
            pass
        shutil.copy2(src, dst)
        copied += 1

    code, out = run(["git", "add", "-A"], cwd=REPO_CACHE, token=token)
    code, out = run(["git", "status", "--porcelain"], cwd=REPO_CACHE, token=token)
    changed = [l for l in out.splitlines() if l.strip()]
    if not changed:
        return True, f"git 通道：无内容变化（复制 {copied} 个文件，仓库已是最新）"
    code, out = run(["git", "commit", "-m", msg], cwd=REPO_CACHE, token=token, timeout=600)
    if code != 0:
        return False, f"commit 失败: {out[-300:]}"
    code, out = run(["git", "push", "origin", f"HEAD:{BRANCH}"], cwd=REPO_CACHE, token=token, timeout=900)
    if code != 0:
        # 远端有更新：抓取后重放一次
        run(["git", "pull", "--rebase", "origin", BRANCH], cwd=REPO_CACHE, token=token, timeout=600)
        code, out = run(["git", "push", "origin", f"HEAD:{BRANCH}"], cwd=REPO_CACHE, token=token, timeout=900)
        if code != 0:
            return False, f"push 失败: {out[-300:]}"
    detail = f"git 通道：单次 commit 推送 {len(changed)} 项变更（复制 {copied} 个文件）"
    if missing:
        detail += f"；缺文件 {', '.join(missing)}"
    return True, detail


# --------------------------------------------------------------------------
# 通道二：Contents API 逐文件（git 不可用时回退）
# --------------------------------------------------------------------------
def api(method, url, token, body=None, retries=4, timeout=45):
    data = json.dumps(body).encode() if body is not None else None
    last = None
    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Authorization", f"Bearer {token}")
        req.add_header("Accept", "application/vnd.github+json")
        req.add_header("X-GitHub-Api-Version", "2022-11-28")
        req.add_header("User-Agent", "shenlun-sync")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            try:
                return e.code, json.loads(e.read().decode())
            except Exception:
                return e.code, {}
        except Exception as e:
            last = e
            if attempt < retries - 1:
                time.sleep(1.5 * (attempt + 1))
    return 0, {"message": str(last) if last else "network error"}


def load_state():
    try:
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(state):
    try:
        os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
        with open(STATE_FILE, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, indent=2)
    except Exception:
        pass


def api_sync(token, names, msg):
    sha_map = {}
    code, tree = 0, {}
    for _ in range(4):
        code, tree = api("GET", TREE_API, token, retries=2, timeout=60)
        if code == 200 and isinstance(tree, dict):
            break
        time.sleep(3)
    if code == 200 and isinstance(tree, dict):
        for item in tree.get("tree", []):
            if item.get("type") == "blob":
                sha_map[item.get("path")] = item.get("sha")
        print(f"文件树已加载：{len(sha_map)} 个文件")
    else:
        print("警告：文件树拉取失败，改为逐文件查询 SHA（可能较慢）", file=sys.stderr)

    state = load_state()
    tasks, skipped = [], []
    for name in names:
        path = os.path.join(SRC, name)
        if not os.path.isfile(path):
            continue
        with open(path, "rb") as f:
            raw = f.read()
        h = hashlib.md5(raw).hexdigest()
        if state.get(name) == h and name in sha_map:
            skipped.append(name)
            continue
        tasks.append((name, sha_map.get(name, ""), base64.b64encode(raw).decode(), h))

    if skipped:
        print(f"跳过 {len(skipped)} 个未变化文件")

    def upload(item):
        name, sha, content, h = item
        enc_name = quote(name, safe="()_.~-")
        code, resp = 0, {}
        for attempt in range(4):
            if not sha:
                gc, meta = api("GET", f"{API}/{enc_name}?ref={BRANCH}", token, retries=2)
                if gc == 200 and isinstance(meta, dict):
                    sha = meta.get("sha", "")
            body = {"message": msg, "content": content, "branch": BRANCH}
            if sha:
                body["sha"] = sha
            code, resp = api("PUT", f"{API}/{enc_name}", token, body, retries=2)
            if code in (200, 201):
                break
            if code in (409, 422):
                sha = ""
                time.sleep(1 + attempt)
                continue
            if code == 0:
                time.sleep(2 + attempt)
                continue
            break
        return name, h, code, resp.get("message", "")

    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futs = {ex.submit(upload, it): it[0] for it in tasks}
        for fut in as_completed(futs):
            name, h, code, errmsg = fut.result()
            if code in (200, 201):
                state[name] = h
                print(f"  OK   {name}")
            else:
                state[name] = ""
                print(f"  FAIL {name} -> HTTP {code} {errmsg}", file=sys.stderr)

    save_state(state)
    ok = sum(1 for it in tasks if state.get(it[0]) == it[3])
    fail = len(tasks) - ok
    if fail:
        print(f"同步完成：{ok} 成功，{fail} 失败", file=sys.stderr)
        return 1
    print(f"GitHub Pages 同步成功：{ok} 个文件已更新（{len(skipped)} 个未变化已跳过）")
    return 0


def main():
    token = get_token()
    if not token:
        print("同步失败：无法获取 GitHub 令牌", file=sys.stderr)
        return 1

    # 自检文件清单：缺 PDF 要点名
    missing_pdf = [f.replace('.html', '.pdf') for f in PUSH_HTML
                   if not os.path.isfile(os.path.join(SRC, f.replace('.html', '.pdf')))]
    if missing_pdf:
        print("警告：以下存档缺少 PDF，网页「下载 PDF」会 404：" + "、".join(missing_pdf), file=sys.stderr)

    msg = f"每日自动同步 {datetime.now().strftime('%Y-%m-%d %H:%M')}（{len(PUSH_HTML)} 份存档 / {len(PUSH_PDF)} 份 PDF）"
    ok, detail = git_sync(token, FILES, msg)
    if ok:
        print(detail)
        print(f"GitHub Pages 同步成功：{len(FILES)} 个文件（含 {len(PUSH_PDF)} 份 PDF）")
        return 0
    print("git 通道失败，回退 Contents API：" + detail, file=sys.stderr)
    return api_sync(token, FILES, msg)


if __name__ == "__main__":
    sys.exit(main())
