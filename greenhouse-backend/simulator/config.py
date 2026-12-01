import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BACKEND_DIR / ".env"

load_dotenv(ENV_FILE)

API_BASE_URL = os.getenv("API_BASE_URL", "http://localhost:5000/api/v1").rstrip("/")
DEVICE_API_TOKEN = os.getenv("DEVICE_API_TOKEN", "dev-device-token")
SIMULATION_INTERVAL = int(os.getenv("SIMULATION_INTERVAL", "5"))
