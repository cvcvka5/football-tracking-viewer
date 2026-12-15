import glob
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_javascript_unit_tests():
    files = sorted(glob.glob(str(ROOT / "tests" / "js" / "*.test.js")))
    assert files
    res = subprocess.run(["node", "--test", *files], capture_output=True, text=True)
    assert res.returncode == 0, res.stdout[-2000:] + res.stderr[-2000:]
