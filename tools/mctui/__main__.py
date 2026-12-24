import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # tools/ (mctui, mcsim)
from mctui.cli import main

try:
    main()
except OSError as e:
    sys.exit(f'error: {e}')
except KeyboardInterrupt:
    sys.exit(130)
