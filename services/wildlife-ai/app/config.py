import os
from pydantic import BaseModel

class Settings(BaseModel):
    host: str = os.getenv("HOST", "127.0.0.1")
    port: int = int(os.getenv("PORT", "8000"))
    service_token: str = os.getenv("AI_SERVICE_TOKEN", "").strip()
    confidence_threshold: float = float(os.getenv("CONFIDENCE_THRESHOLD", "0.45"))
    iou_threshold: float = float(os.getenv("IOU_THRESHOLD", "0.50"))
    model_path: str = os.getenv("MODEL_PATH", "")
    device: str = os.getenv("DEVICE", "cpu")
    
    # Conservation focus labels
    filter_classes: list[str] = [
        c.strip().lower() for c in os.getenv(
            "FILTER_CLASSES",
            "bird,deer,bear,coyote,wolf,fox,cat,dog,rabbit,raccoon,wild_boar,person"
        ).split(",") if c.strip()
    ]

    # Explicit CORS allowlist: Never use wildcard '*' with allow_credentials=True
    cors_allowed_origins: list[str] = [
        origin.strip() for origin in os.getenv(
            "CORS_ALLOWED_ORIGINS",
            "http://localhost:3000,http://127.0.0.1:3000"
        ).split(",") if origin.strip()
    ]

settings = Settings()
