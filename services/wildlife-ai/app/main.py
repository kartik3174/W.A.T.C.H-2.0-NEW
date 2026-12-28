from fastapi import FastAPI, UploadFile, File, HTTPException, Header, Depends
from fastapi.middleware.cors import CORSMiddleware
import hmac
import logging
import io
import os

from .config import settings
from .detector import (
    detector,
    ModelNotReadyError,
    WILDLIFE_CLASSES,
    DOMESTIC_CLASSES,
    HUMAN_CLASSES,
    VEHICLE_CLASSES,
)
from .schemas import DetectionResponse, HealthResponse, ModelInfoResponse

logger = logging.getLogger("wildlife-ai-api")
logging.basicConfig(level=logging.INFO)

# Production must never silently disable service-to-service authentication.
if os.getenv("NODE_ENV", "").lower() == "production" and not settings.service_token:
    raise RuntimeError("AI_SERVICE_TOKEN must be configured in production.")

MAX_UPLOAD_SIZE = 10 * 1024 * 1024 # 10 MB
READ_CHUNK_SIZE = 64 * 1024 # 64 KB

def verify_service_token(
    x_service_token: str | None = Header(default=None, alias="X-Service-Token")
):
    if not settings.service_token:
        if os.getenv("NODE_ENV", "").lower() == "production":
            raise HTTPException(status_code=503, detail="AI service authentication is not configured.")
        return
    if not x_service_token or not hmac.compare_digest(
        x_service_token.strip(), settings.service_token
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid or missing X-Service-Token header.",
        )

app = FastAPI(
    title="W.A.T.C.H Wildlife AI Inference API",
    description="Edge & Cloud neural object detection service for wildlife tracking, species classification, and conservation monitoring.",
    version="2.0.0"
)

# Configure explicit CORS allowlist: Never combine wildcard '*' with allow_credentials=True
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

@app.get("/health", response_model=HealthResponse)
def health_check():
    return HealthResponse(
        status=detector.status,
        service="wildlife-ai",
        model_loaded=detector.is_loaded,
        model_name=detector.model_name,
        device=settings.device,
        filter_classes=settings.filter_classes
    )

@app.get("/models", response_model=ModelInfoResponse, dependencies=[Depends(verify_service_token)])
def get_model_info():
    all_classes = sorted(list(WILDLIFE_CLASSES | DOMESTIC_CLASSES | HUMAN_CLASSES | VEHICLE_CLASSES))
    return ModelInfoResponse(
        model_name=detector.model_name,
        model_path=settings.model_path or "default (yolov8n COCO / custom wildlife)",
        is_custom_wildlife=detector.is_custom_wildlife,
        confidence_threshold=settings.confidence_threshold,
        supported_classes=all_classes
    )

@app.post("/detect", response_model=DetectionResponse, dependencies=[Depends(verify_service_token)])
async def detect_wildlife(
    image: UploadFile = File(...)
):
    # 1. Readiness Check: Never fabricate or pretend to analyze when model is not loaded
    if detector.status != "ready":
        raise HTTPException(
            status_code=503,
            detail=f"Wildlife AI inference service is not ready (status: '{detector.status}'). "
                   f"Please supply model weights at MODEL_PATH or install ultralytics."
        )

    # 2. Content Type Validation
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type '{image.content_type}'. Must be a valid image format (JPEG/PNG/WebP)."
        )

    try:
        # Read upload in bounded chunks to prevent OOM before size check
        chunks: list[bytes] = []
        total_bytes = 0
        while True:
            chunk = await image.read(READ_CHUNK_SIZE)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > MAX_UPLOAD_SIZE:
                raise HTTPException(
                    status_code=413,
                    detail=f"Image size exceeds maximum limit of {MAX_UPLOAD_SIZE / (1024 * 1024)}MB."
                )
            chunks.append(chunk)

        if total_bytes == 0:
            raise HTTPException(status_code=400, detail="Uploaded image is empty (0 bytes).")

        image_bytes = b"".join(chunks)

        # 3. Magic bytes inspection
        if len(image_bytes) < 12:
            raise HTTPException(status_code=400, detail="Corrupt or truncated image payload.")

        # Check JPEG (FF D8 FF), PNG (89 50 4E 47), WebP (RIFF....WEBP)
        is_valid_header = (
            (image_bytes[:3] == b"\xff\xd8\xff") or
            (image_bytes[:4] == b"\x89PNG") or
            (image_bytes[:4] == b"RIFF" and image_bytes[8:12] == b"WEBP")
        )
        if not is_valid_header:
            raise HTTPException(status_code=400, detail="Uploaded file header does not match valid JPEG, PNG, or WebP magic bytes.")

        detections, inference_time_ms, width, height = detector.detect(image_bytes)

        notes = None
        if not detector.is_custom_wildlife:
            notes = (
                "Notice: Running with base detector. For specialized species classification "
                "(e.g., distinguishing coyote from wolf or specific deer subspecies), "
                "supply custom weights in MODEL_PATH or train on the MegaDetector dataset."
            )

        return DetectionResponse(
            success=True,
            status="completed",
            model_name=detector.model_name,
            inference_time_ms=inference_time_ms,
            total_detections=len(detections),
            detections=detections,
            image_width=width,
            image_height=height,
            notes=notes
        )

    except ModelNotReadyError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Inference processing failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Inference processing failed on the AI server.")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("services.wildlife-ai.app.main:app", host=settings.host, port=settings.port, reload=True)
