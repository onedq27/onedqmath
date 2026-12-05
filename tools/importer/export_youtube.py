"""One-off export of the sibling video project (../youtube) for import into the site.

    PYTHONDONTWRITEBYTECODE=1 uv run --project ../youtube --no-sync python tools/importer/export_youtube.py

Reads ../youtube read-only and writes import/out/problems.json (contains the real
answers: gitignored, never commit) and import/out/figures/NNN.png.
"""

from __future__ import annotations

import ast
import importlib.util
import json
import re
import sys
from pathlib import Path

# ../youtube is read-only: never leave __pycache__ there when importing its scenes.
sys.dont_write_bytecode = True

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
YOUTUBE = REPO.parent / "youtube"
OUT = REPO / "import" / "out"

DROPPED_SENTENCES = (
    "Pause and try it before the solution appears.",
    "Write your answer in the comments!",
)

# Frame geometry: 1080x1920 video = 9 x 16 scene units, y from +8 (top) to -8.
PX_PER_UNIT = 120
FRAME_TIME = 1.5
# Crop boxes in scene units (x0, x1, y_top, y_bottom). The figure zone is centred at
# (0, 2.7), at most 8 x 5; the question is at y 6.2 and the bar at 5.55.
DEFAULT_CROP = (-4.2, 4.2, 5.25, -0.9)
MATCH_CROP = (-4.2, 4.2, 4.6, 0.0)  # question at 5.5, bar at 4.85
STICKS_CROP = (-4.2, 4.2, 4.4, 1.6)  # matchstick equations span y 1.9 .. 4.1
LOGO_X_MAX = -1.0  # the old logo (bottom left) spans x -4.2 .. -1.2, y 0.1 .. -0.8
LOGO_Y_TOP = 0.15
# Per-problem overrides, filled in after looking at every PNG.
CROP_OVERRIDES: dict[int, tuple[float, float, float, float]] = {}
for _n in (20, 21):  # counting videos: question at 5.5, bar at 4.85
    CROP_OVERRIDES[_n] = MATCH_CROP
for _n in (15, 16, 17):  # matchsticks: same question and bar, and nothing below the sticks
    CROP_OVERRIDES[_n] = STICKS_CROP


def clean_statement(description: str) -> str:
    text = description
    for sentence in DROPPED_SENTENCES:
        text = text.replace(sentence, "")
    return " ".join(text.split())


def topic_for(tags: list[str]) -> str:
    if "geometry" in tags:
        return "Geometry"
    if "algebra" in tags:
        return "Algebra"
    return "Puzzles"


def problem_dirs() -> list[Path]:
    dirs = [d for d in (YOUTUBE / "problems").iterdir() if d.is_dir() and d.name.split("_")[0].isdigit()]
    return sorted(dirs, key=lambda d: int(d.name.split("_")[0]))


def load_scene_module(directory: Path):
    """Import scene.py without rendering anything (the Problem class is only defined)."""
    if str(YOUTUBE) not in sys.path:
        sys.path.insert(0, str(YOUTUBE))
    spec = importlib.util.spec_from_file_location(f"scene_{directory.name}", directory / "scene.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _string_arg(node: ast.AST) -> str | None:
    """Best-effort TeX text of a call argument: plain strings and f-strings (holes shown as {...})."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        parts = []
        for v in node.values:
            if isinstance(v, ast.Constant):
                parts.append(str(v.value))
            else:
                parts.append("{" + ast.unparse(v.value) + "}")
        return "".join(parts)
    return None


def scene_steps(source: str) -> list[str]:
    """TeX strings of every self.step(...) / self.answer(...) call, in source order."""
    steps: list[tuple[int, int, str]] = []
    for node in ast.walk(ast.parse(source)):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "self"
            and node.func.attr in ("step", "answer")
            and node.args
        ):
            text = _string_arg(node.args[0])
            if text is None:
                text = "<" + ast.unparse(node.args[0]) + ">"
            steps.append((node.lineno, node.col_offset, text))
    return [t for _, _, t in sorted(steps)]


def export_problem(directory: Path) -> dict:
    number = int(directory.name.split("_")[0])
    slug = directory.name.split("_", 1)[1]
    module = load_scene_module(directory)
    from channel.meta import load_meta  # importable once ../youtube is on sys.path

    meta = load_meta(directory)
    answer = module.ANSWER
    entry = {
        "number": number,
        "slug": slug,
        "title": meta.title,
        "statement": clean_statement(meta.description),
        "topics": [topic_for(meta.tags)],
        "level": meta.difficulty,
        "answer": repr(answer),
        "answer_is_int": isinstance(answer, int) and not isinstance(answer, bool),
    }
    if hasattr(module, "ANSWER_TEX"):
        entry["answer_tex"] = str(module.ANSWER_TEX)
    entry["steps"] = scene_steps((directory / "scene.py").read_text(encoding="utf-8"))
    return entry


def grab_figure(video: Path, target: Path, crop: tuple[float, float, float, float]) -> None:
    import av
    from PIL import Image

    with av.open(str(video)) as container:
        stream = container.streams.video[0]
        container.seek(int(FRAME_TIME / stream.time_base), stream=stream, backward=True)
        frame = None
        for f in container.decode(stream):
            frame = f
            if f.time is not None and f.time >= FRAME_TIME:
                break
        if frame is None:
            raise RuntimeError(f"no frame in {video}")
        image = frame.to_image()
    scale = image.width / 1080 * PX_PER_UNIT
    x0, x1, y_top, y_bottom = crop
    box = (
        round((x0 + 4.5) * scale),
        round((8 - y_top) * scale),
        round((x1 + 4.5) * scale),
        round((8 - y_bottom) * scale),
    )
    figure = image.crop(box)
    # Older videos (001-017) carry the channel logo bottom left, below y = 0.1: paint it out
    # with the background colour (the figure zone never reaches that far down or left).
    if y_bottom < LOGO_Y_TOP:  # the crop reaches the logo's height
        background = figure.getpixel((0, 0))
        top = round((y_top - LOGO_Y_TOP) * scale)
        mask = Image.new("RGB", (round((LOGO_X_MAX - x0) * scale), figure.height - top), background)
        figure.paste(mask, (0, top))
    figure.save(target)


def main() -> None:
    (OUT / "figures").mkdir(parents=True, exist_ok=True)
    problems = []
    for directory in problem_dirs():
        entry = export_problem(directory)
        n = entry["number"]
        video = YOUTUBE / "out" / f"{directory.name}.mp4"
        grab_figure(video, OUT / "figures" / f"{n:03d}.png", CROP_OVERRIDES.get(n, DEFAULT_CROP))
        problems.append(entry)
        print(f"{n:03d} {entry['title']}  answer={entry['answer']}")
    (OUT / "problems.json").write_text(json.dumps(problems, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{len(problems)} problems written to {OUT}")


if __name__ == "__main__":
    main()
