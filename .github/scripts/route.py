#!/usr/bin/env python3
"""Which parts a change must check. stdin: changed paths, one per line. Prints code=true|false, parts=<JSON list>, backend=, images=<JSON matrix>.

Anything not known to belong to one part checks everything (.github, root files, the root scripts); documents alone check nothing.
The error catalog of the backend is copied into every site, so it checks everything.
"""
import json
import sys

PARTS = ["backend", "id", "admin", "exercises", "event"]
IMAGES = {
    "backend": {"name": "backend", "image": "cybericebox/backend", "context": "backend", "file": "backend/Dockerfile"},
    **{p: {"name": f"{p}-frontend", "image": f"cybericebox/{p}-frontend", "context": p, "file": f"{p}/deploy/Dockerfile"}
       for p in PARTS[1:]},
}


def is_doc(path):
    name = path.rsplit("/", 1)[-1]
    parts = path.split("/")
    in_docs = "docs" in parts[:2] and (parts[0] == "docs" or parts[0] in PARTS)
    return path.endswith(".md") or in_docs or name in (".gitignore", "LICENSE")

def route(paths):
    picked = set()
    for path in (p.strip() for p in paths):
        if not path or is_doc(path):
            continue
        part = path.split("/", 1)[0]
        if "/" not in path or part not in PARTS or path.startswith("backend/error-catalog/"):
            return list(PARTS)
        picked.add(part)
    return [p for p in PARTS if p in picked]


def main():
    everything = "--all" in sys.argv
    parts = list(PARTS) if everything else route(sys.stdin.read().splitlines())
    sites = [p for p in parts if p != "backend"]
    print(f"code={'true' if parts else 'false'}")
    print(f"backend={'true' if 'backend' in parts else 'false'}")
    for p in PARTS[1:]:
        print(f"{p}={'true' if p in parts else 'false'}")
    print(f"sites={json.dumps(sites)}")
    print(f"images={json.dumps([IMAGES[p] for p in parts])}")


if __name__ == "__main__":
    main()
