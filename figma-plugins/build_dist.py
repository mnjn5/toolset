# -*- coding: utf-8 -*-
"""figma-plugins 아래 manifest.json이 있는 폴더마다 dist/<폴더명>.zip을 만든다.

사용: python figma-plugins/build_dist.py
"""
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / 'dist'


def main():
    DIST.mkdir(exist_ok=True)
    for d in sorted(p for p in ROOT.iterdir() if p.is_dir() and (p / 'manifest.json').exists()):
        out = DIST / (d.name + '.zip')
        with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
            for f in sorted(d.rglob('*')):
                if f.is_file() and not f.name.startswith('.'):
                    z.write(f, Path(d.name) / f.relative_to(d))
        print('생성:', out.relative_to(ROOT.parent))


if __name__ == '__main__':
    main()
