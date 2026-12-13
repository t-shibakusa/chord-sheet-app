import os
import socket
import sys
from pathlib import Path

import uvicorn

updates = os.environ.get("CHORD_SHEET_PYTHON_UPDATES")
if updates:
    Path(updates).mkdir(parents=True, exist_ok=True)
    sys.path.insert(0, updates)

from backend.main import app


class AnalysisServer(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if self.started:
            print(f"PORT={sockets[0].getsockname()[1]}", flush=True)


def main():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        server = AnalysisServer(uvicorn.Config(app, log_level="warning", access_log=False))
        server.run(sockets=[listener])


if __name__ == "__main__":
    main()
