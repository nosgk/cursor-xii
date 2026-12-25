#!/usr/bin/env python3
"""Compute the next semantic version tag and build number from Git tags for Windows 11 builds."""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

BASE_VERSION_DEFAULT = "1.0.0"
BASE_BUILD_DEFAULT = 0

CORE_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
V_TAG_RE = re.compile(r"^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$")
PRE_NUM_RE = re.compile(r"^pre\.(\d+)$")


def parse_core(raw: str) -> tuple[int, int, int]:
    match = CORE_RE.match(raw.strip())
    if not match:
        raise ValueError(f"Invalid semantic version core: {raw!r}")
    return int(match.group(1)), int(match.group(2)), int(match.group(3))


def list_git_tags() -> list[str]:
    result = subprocess.run(
        ["git", "tag", "--list"],
        check=True,
        capture_output=True,
        text=True,
    )
    return [line.strip() for line in result.stdout.splitlines() if line.strip()]


def _v_tag_sort_key(tag: str) -> tuple[int, int, int, int, int, str]:
    match = V_TAG_RE.match(tag)
    assert match is not None
    major, minor, patch = int(match.group(1)), int(match.group(2)), int(match.group(3))
    pre = match.group(4)
    if pre is None:
        return (major, minor, patch, 1, 0, "")
    pre_match = PRE_NUM_RE.match(pre)
    pre_num = int(pre_match.group(1)) if pre_match else 0
    return (major, minor, patch, 0, pre_num, pre)


def find_previous_tag(tags: list[str], release_type: str = "pre-release") -> str:
    """选择变更摘要的基线标签。

    - 正式发布优先相对上一正式 3 段标签；
    - 预发布相对最近一次任意 3 段标签；
    - 仓库暂无历史标签时返回空字符串。
    """
    v_tags = [tag for tag in tags if V_TAG_RE.match(tag)]
    if release_type == "release":
        stable_v_tags = [
            tag
            for tag in v_tags
            if (m := V_TAG_RE.match(tag)) is not None and m.group(4) is None
        ]
        if stable_v_tags:
            return max(stable_v_tags, key=_v_tag_sort_key)
        if v_tags:
            return max(v_tags, key=_v_tag_sort_key)
        return ""

    if v_tags:
        return max(v_tags, key=_v_tag_sort_key)
    return ""


def compute_next_version(
    *,
    tags: list[str],
    release_type: str,
    bump: str,
    run_number: int,
    base_version: str = BASE_VERSION_DEFAULT,
    base_build: int = BASE_BUILD_DEFAULT,
) -> dict[str, str]:
    if release_type not in ("pre-release", "release"):
        raise ValueError(f"Unsupported release_type: {release_type!r}")
    if bump not in ("patch", "minor", "major"):
        raise ValueError(f"Unsupported bump: {bump!r}")
    if run_number < 1:
        raise ValueError(f"run_number must be >= 1, got {run_number}")

    floor_core = parse_core(base_version)
    floor_build = base_build

    existing_tags = set(tags)
    all_v_tag_count = 0
    stable_cores: set[tuple[int, int, int]] = set()
    active_pre_cores: set[tuple[int, int, int]] = set()
    pre_max_by_core: dict[tuple[int, int, int], int] = {}

    for tag in tags:
        match = V_TAG_RE.match(tag)
        if not match:
            continue
        all_v_tag_count += 1
        core = (int(match.group(1)), int(match.group(2)), int(match.group(3)))
        if core < floor_core:
            continue
        pre = match.group(4)
        if pre is None:
            stable_cores.add(core)
        else:
            active_pre_cores.add(core)
            pre_match = PRE_NUM_RE.match(pre)
            if pre_match:
                pre_num = int(pre_match.group(1))
                pre_max_by_core[core] = max(pre_max_by_core.get(core, 0), pre_num)

    latest_stable = max(stable_cores) if stable_cores else None

    if latest_stable is None:
        if bump == "major":
            bumped_core = (floor_core[0] + 1, 0, 0)
        elif bump == "minor":
            bumped_core = (floor_core[0], floor_core[1] + 1, 0)
        else:
            bumped_core = floor_core
    else:
        if bump == "major":
            bumped_core = (latest_stable[0] + 1, 0, 0)
        elif bump == "minor":
            bumped_core = (latest_stable[0], latest_stable[1] + 1, 0)
        else:
            bumped_core = (latest_stable[0], latest_stable[1], latest_stable[2] + 1)

    unreleased_pre_cores = [
        core
        for core in active_pre_cores
        if latest_stable is None or core > latest_stable
    ]
    target_core = max([bumped_core, *unreleased_pre_cores])

    core_str = f"{target_core[0]}.{target_core[1]}.{target_core[2]}"
    if release_type == "pre-release":
        next_pre = pre_max_by_core.get(target_core, 0) + 1
        build_name = f"{core_str}-pre.{next_pre}"
    else:
        build_name = core_str

    tag = f"v{build_name}"
    if tag in existing_tags:
        raise ValueError(f"Computed tag {tag!r} already exists in repository tags")

    build_number = floor_build + max(run_number, all_v_tag_count + 1)
    # WiX MSI 仅接受纯数字 SemVer (major.minor.patch 或 major.minor.patch+numeric)
    wix_version = core_str if release_type == "release" else f"{core_str}+{build_number}"
    previous_tag = find_previous_tag(tags, release_type=release_type)

    return {
        "tag": tag,
        "core_version": core_str,
        "build_name": build_name,
        "wix_version": wix_version,
        "build_number": str(build_number),
        "full_version": f"{build_name}+{build_number}",
        "is_prerelease": "true" if release_type == "pre-release" else "false",
        "previous_tag": previous_tag,
    }


def _run_self_tests() -> None:
    empty: list[str] = []

    # 1. 初始起点 v1.0.0
    r = compute_next_version(tags=empty, release_type="pre-release", bump="patch", run_number=1)
    assert r["tag"] == "v1.0.0-pre.1" and r["build_number"] == "1" and r["previous_tag"] == "", r
    assert r["wix_version"] == "1.0.0+1", r

    r = compute_next_version(tags=empty, release_type="release", bump="patch", run_number=1)
    assert r["tag"] == "v1.0.0" and r["wix_version"] == "1.0.0" and r["previous_tag"] == "", r

    r = compute_next_version(tags=empty, release_type="pre-release", bump="minor", run_number=2)
    assert r["tag"] == "v1.1.0-pre.1", r

    r = compute_next_version(tags=empty, release_type="release", bump="major", run_number=3)
    assert r["tag"] == "v2.0.0", r

    # 2. 预发布递增与转正
    t1 = ["v1.0.0-pre.1"]
    r = compute_next_version(tags=t1, release_type="pre-release", bump="patch", run_number=2)
    assert r["tag"] == "v1.0.0-pre.2" and r["build_number"] == "2" and r["previous_tag"] == "v1.0.0-pre.1", r

    r = compute_next_version(tags=t1, release_type="release", bump="patch", run_number=3)
    assert r["tag"] == "v1.0.0" and r["build_number"] == "3" and r["previous_tag"] == "v1.0.0-pre.1", r

    # 3. 正式版 v1.0.0 后继续递增至 v1.0.1-pre.1
    t2 = ["v1.0.0-pre.1", "v1.0.0-pre.2", "v1.0.0"]
    r = compute_next_version(tags=t2, release_type="pre-release", bump="patch", run_number=4)
    assert r["tag"] == "v1.0.1-pre.1" and r["previous_tag"] == "v1.0.0", r

    r = compute_next_version(tags=t2, release_type="release", bump="patch", run_number=4)
    assert r["tag"] == "v1.0.1" and r["previous_tag"] == "v1.0.0", r

    # 4. 存在更高未转正预发布（v1.1.0-pre.1）时，默认 patch 沿用 1.1.0
    t3 = [*t2, "v1.1.0-pre.1"]
    r = compute_next_version(tags=t3, release_type="pre-release", bump="patch", run_number=5)
    assert r["tag"] == "v1.1.0-pre.2" and r["previous_tag"] == "v1.1.0-pre.1", r

    r = compute_next_version(tags=t3, release_type="release", bump="patch", run_number=6)
    assert r["tag"] == "v1.1.0" and r["previous_tag"] == "v1.0.0", r

    print("All next_version.py self-tests passed.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--release-type",
        choices=("pre-release", "release"),
        default="pre-release",
    )
    parser.add_argument(
        "--bump",
        choices=("patch", "minor", "major"),
        default="patch",
    )
    parser.add_argument("--run-number", type=int, default=1)
    parser.add_argument("--base-version", default=BASE_VERSION_DEFAULT)
    parser.add_argument("--base-build", type=int, default=BASE_BUILD_DEFAULT)
    parser.add_argument(
        "--tags",
        default=None,
        help="Optional comma-separated tag list override (for testing).",
    )
    parser.add_argument(
        "--github-output",
        type=Path,
        default=None,
        help="Optional path to append key=value outputs (e.g. $GITHUB_OUTPUT).",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run built-in unit tests and exit.",
    )
    args = parser.parse_args(argv)

    if args.self_test:
        _run_self_tests()
        return 0

    tags = (
        [t.strip() for t in args.tags.split(",") if t.strip()]
        if args.tags is not None
        else list_git_tags()
    )

    result = compute_next_version(
        tags=tags,
        release_type=args.release_type,
        bump=args.bump,
        run_number=args.run_number,
        base_version=args.base_version,
        base_build=args.base_build,
    )

    lines = [f"{key}={value}" for key, value in result.items()]
    for line in lines:
        print(line)

    if args.github_output is not None:
        with args.github_output.open("a", encoding="utf-8") as fh:
            for line in lines:
                fh.write(f"{line}\n")

    return 0


if __name__ == "__main__":
    sys.exit(main())
