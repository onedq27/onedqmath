"""The picture of a site-only problem (one that has no video), drawn in the videos' style.

    cd ../youtube && uv run python ../onedqmath/tools/importer/still_site.py \
        ../onedqmath/import/scenes/045.py --out ../onedqmath/import/out/figures/045.png

The scene file defines `class Problem(ShortScene)` whose construct() builds the figure, calls
`self.intro(Group(...), "question")` and then `self.think()`. The picture is taken at think(),
so nothing after it (no step, no answer) can be on it. It is cropped like the pictures of the
videos: the figure zone only, 1008 x 738, without the question line.

It runs inside the video project's environment (manim and the `channel` package) and reads
that project only; it writes nothing there. Scenes live under import/, which git ignores.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

YOUTUBE = Path(__file__).resolve().parents[3] / "youtube"
BOX = (-4.2, 4.2, 5.25, -0.9)  # x_left, x_right, y_top, y_bottom in frame units (9 x 16, y from 8 down to -8)

WRAPPER = '''
import importlib.util, os
spec = importlib.util.spec_from_file_location("site_problem", os.environ["STILL_SCENE"])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class _Stop(Exception):
    pass

class Still(mod.Problem):
    def setup(self):
        os.environ.pop("SHORT_MUSIC", None)
        super().setup()

    def think(self, seconds=3.0):
        raise _Stop

    def construct(self):
        try:
            super().construct()
        except _Stop:
            return
        raise SystemExit("this scene never calls think(): no frame is known to be free of the answer")
'''


def pixels(box: tuple[float, float, float, float]) -> tuple[int, int, int, int]:
    x0, x1, top, bottom = box
    if not (-4.5 <= x0 < x1 <= 4.5 and -8 <= bottom < top <= 8):
        raise ValueError(f"box {box} is outside the 9 x 16 frame or inside out")
    return round((x0 + 4.5) * 120), round((8 - top) * 120), round((x1 + 4.5) * 120), round((8 - bottom) * 120)


def make(scene: Path, out: Path, box: tuple[float, float, float, float] = BOX) -> Path:
    with tempfile.TemporaryDirectory() as tmp:
        wrapper = Path(tmp) / "still_scene.py"
        wrapper.write_text(WRAPPER, encoding="utf-8")
        media = Path(tmp) / "media"
        env = dict(os.environ)
        env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(YOUTUBE), env.get("PYTHONPATH")]))
        env["STILL_SCENE"] = str(scene.resolve())
        env.pop("SHORT_MUSIC", None)
        cmd = [
            sys.executable, "-W", "ignore", "-m", "manim", "render", str(wrapper), "Still",
            "-s", "-r", "1080,1920", "--media_dir", str(media), "-o", "still", "-v", "WARNING",
        ]
        subprocess.run(cmd, check=True, env=env, cwd=tmp)
        produced = sorted(media.glob("images/**/still*.png"), key=lambda p: p.stat().st_mtime)
        if not produced:
            raise RuntimeError(f"manim finished but no picture was found under {media}")
        frame = Image.open(produced[-1]).convert("RGB")
    out.parent.mkdir(parents=True, exist_ok=True)
    frame.crop(pixels(box)).save(out)
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="The picture of a site-only problem.")
    parser.add_argument("scene", help="path of the scene file, e.g. import/scenes/045.py")
    parser.add_argument("--out", required=True, help="where to write the PNG")
    parser.add_argument("--box", help="x_left,x_right,y_top,y_bottom in frame units instead of the usual crop")
    args = parser.parse_args(argv)
    try:
        box = tuple(float(v) for v in args.box.split(",")) if args.box else BOX
        if len(box) != 4:
            raise ValueError("--box takes four numbers")
        pixels(box)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    try:
        target = make(Path(args.scene), Path(args.out), box)
    except subprocess.CalledProcessError as e:
        print(f"error: no picture made (manim exit code {e.returncode})", file=sys.stderr)
        return 1
    print(f"done: {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
