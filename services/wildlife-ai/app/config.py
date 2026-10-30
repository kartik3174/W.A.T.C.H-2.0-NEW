import os
from pydantic import BaseModel

class Settings(BaseModel):
    host: str = os.getenv("HOST", "0.0.0.0")
    port: int = int(os.getenv("PORT", "8000"))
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

settings = Settings()
