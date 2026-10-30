from typing import List, Optional, Dict, Any
from pydantic import BaseModel, Field

class BoundingBox(BaseModel):
    x1: float = Field(..., description="Normalized top-left X coordinate (0.0 - 1.0)")
    y1: float = Field(..., description="Normalized top-left Y coordinate (0.0 - 1.0)")
    x2: float = Field(..., description="Normalized bottom-right X coordinate (0.0 - 1.0)")
    y2: float = Field(..., description="Normalized bottom-right Y coordinate (0.0 - 1.0)")

class DetectionItem(BaseModel):
    label: str = Field(..., description="Detected class name (e.g. deer, bird, bear, person)")
    confidence: float = Field(..., description="Detection confidence score (0.0 - 1.0)")
    category: str = Field(default="wildlife", description="Classification: wildlife, domestic, human, vehicle")
    box: Optional[BoundingBox] = None

class DetectionResponse(BaseModel):
    success: bool
    status: str
    model_name: str
    inference_time_ms: float
    total_detections: int
    detections: List[DetectionItem]
    image_width: int
    image_height: int
    notes: Optional[str] = None

class HealthResponse(BaseModel):
    status: str
    service: str
    model_loaded: bool
    model_name: str
    device: str
    filter_classes: List[str]

class ModelInfoResponse(BaseModel):
    model_name: str
    model_path: str
    is_custom_wildlife: bool
    confidence_threshold: float
    supported_classes: List[str]
