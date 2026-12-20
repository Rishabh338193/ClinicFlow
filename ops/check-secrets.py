"""Offline, value-free checks for the current tree and reachable Git objects."""
import os
from pathlib import Path
import re
import subprocess

def git(*args):
    return subprocess.check_output(["git", *args])

checks = {
    "private key": rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----",
    "provider token": rb"(?:gh[pousr]_|github_pat_|AKIA|sk_live_|xox[baprs]-)[A-Za-z0-9_-]{16,}",
    "literal signing key": rb"""JWT_(?:REFRESH|ACCESS)_SECRET\s*[:=]\s*["']?[a-zA-Z0-9+/=_-]{32,}""",
    "database credential": rb"(?:postgres(?:ql)?|mongodb(?:\+srv)?|rediss?)://[^/\s:]+:[^@\s\x22\x27`$]{8,}@",
}
rules = {name: re.compile(pattern) for name, pattern in checks.items()}
known = set()
for suffix in ["", ".redis", ".mongo-root", ".mongo-app"]:
    file = Path("server/.env" + suffix)
    if file.is_file() and not file.is_symlink():
        for entry in file.read_bytes().splitlines():
            key, _, value = entry.partition(b"=")
            if suffix or key in (b"JWT_ACCESS_SECRET", b"JWT_REFRESH_SECRET", b"REDIS_URL", b"MONGODB_URI", b"DATABASE_URL"):
                secret = (entry if suffix else value).strip().strip(b"'\x22")
                if len(secret) >= 12:
                    known.add(secret)
failures = set()

def check(path, data):
    name = Path(path).name
    if (name.startswith(".env") and name != ".env.example") or name.endswith((".dump",".p12",".key",".pfx")):
        failures.add(("sensitive filename", path))
    if any(value in data for value in known):
        failures.add(("local secret", path))
    for kind, pattern in rules.items():
        for match in pattern.finditer(data):
            # Exempt only reviewed placeholder literals. Never exempt local key matches.
            if kind in ("database credential","literal signing key") and (name == ".env.example" or "/.agents/skills/" in path):
                if re.search(rb"(?i)password|your_|placeholder|replace|username|<|example",match.group()):
                    continue
            failures.add((kind, path))

paths=git("ls-files","-z","--cached","--others","--exclude-standard").split(b"\0")
for raw in filter(None,paths):
    file=Path(os.fsdecode(raw))
    if file.is_file() and not file.is_symlink():
        check(str(file),file.read_bytes())
for file in Path("client/dist").rglob("*"):
    if file.is_file() and not file.is_symlink():
        check(str(file),file.read_bytes())

objects = git("rev-list","--objects","--all").splitlines()
count = 0
with subprocess.Popen(["git","cat-file","--batch"],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
    for obj in objects:
        key,_,raw=obj.partition(b" ")
        proc.stdin.write(key+b"\n")
        proc.stdin.flush()
        _,kind,size=proc.stdout.readline().split()
        data=proc.stdout.read(int(size))
        proc.stdout.read(1)
        if kind in (b"blob",b"commit",b"tag"):
            check(os.fsdecode(raw) if raw else "metadata",data)
            count+=1
    proc.stdin.close()
print("Checked working files, client bundle if present and",count,"historical objects.")
for kind,path in sorted(failures):
    print(kind, "in", ascii(path))
raise SystemExit(bool(failures))
