import os
import time
import io
import logging
from typing import List, Tuple, Dict, Any, Optional, Literal
from PIL import Image

from .config import settings
from .schemas import DetectionItem, BoundingBox

Image.MAX_IMAGE_PIXELS = 4096 * 4096  # ~16.7 MP ceiling against decompression bombs

logger = logging.getLogger("wildlife-detector")
logging.basicConfig(level=logging.INFO)

ModelStatus = Literal["ready", "model_missing", "dependency_missing", "loading", "inference_error"]

# Comprehensive taxonomy of wildlife species
WILDLIFE_CLASSES = {
    # Big Cats
    "tiger", "bengal_tiger", "lion", "leopard", "cheetah", "jaguar", "cougar", "bobcat", "snow_leopard",
    # Cervids & Ungulates
    "deer", "spotted_deer", "elk", "moose", "reindeer", "wild_boar", "bison", "antelope", "gazelle", "zebra", "giraffe",
    # Mega-fauna
    "elephant", "asian_elephant", "african_elephant", "rhino", "hippopotamus",
    # Carnivores & Predators
    "bear", "black_bear", "brown_bear", "grizzly_bear", "polar_bear", "wolf", "gray_wolf", "coyote", "fox", "red_fox", "hyena",
    # Primates
    "monkey", "langur", "macaque", "chimpanzee", "gorilla", "baboon",
    # Small Mammals
    "rabbit", "hare", "squirrel", "raccoon", "badger", "beaver", "otter", "skunk", "porcupine", "mongoose",
    # Birds / Avian
    "bird", "owl", "barn_owl", "eagle", "golden_eagle", "hawk", "falcon", "vulture", "peacock", "duck", "goose",
    # Reptiles
    "snake", "python", "cobra", "crocodile", "alligator", "lizard", "turtle"
}

DOMESTIC_CLASSES = {
    "dog", "cat", "cow", "bull", "horse", "sheep", "goat", "pig", "donkey"
}

HUMAN_CLASSES = {
    "person", "man", "woman", "human"
}

VEHICLE_CLASSES = {
    "car", "truck", "bus", "motorcycle", "bicycle", "boat", "airplane"
}

class ModelNotReadyError(Exception):
    def __init__(self, status: ModelStatus, message: str):
        super().__init__(message)
        self.status = status

class WildlifeDetector:
    def __init__(self):
        self.model = None
        self.model_name = "uninitialized"
        self.is_custom_wildlife = False
        self.status: ModelStatus = "loading"
        self.is_loaded = False
        self._initialize_model()

    def _initialize_model(self):
        """
        Loads YOLO model weights if ultralytics is installed and model file exists.
        Accurately reports readiness state without fabrication.
        """
        try:
            from ultralytics import YOLO
            
            if settings.model_path and os.path.exists(settings.model_path):
                logger.info(f"Loading custom wildlife model from: {settings.model_path}")
                self.model = YOLO(settings.model_path)
                self.model_name = os.path.basename(settings.model_path)
                self.is_custom_wildlife = True
                self.status = "ready"
                self.is_loaded = True
            elif os.path.exists("yolov8n.pt"):
                logger.info("Initializing base YOLOv8n detector from local weights.")
                self.model = YOLO("yolov8n.pt")
                self.model_name = "yolov8n-base"
                self.is_custom_wildlife = False
                self.status = "ready"
                self.is_loaded = True
            else:
                logger.warning(
                    "[AI Service] Model weights file not found on disk. "
                    "Operating in model_missing state."
                )
                self.model = None
                self.model_name = "weights-missing"
                self.is_custom_wildlife = False
                self.status = "model_missing"
                self.is_loaded = False
        except ImportError:
            logger.warning(
                "[AI Service] ultralytics package not installed in current Python environment. "
                "Operating in dependency_missing state."
            )
            self.model = None
            self.model_name = "ultralytics-unavailable"
            self.is_custom_wildlife = False
            self.status = "dependency_missing"
            self.is_loaded = False
        except Exception as e:
            logger.error(f"[AI Service] Error loading model weights: {e}")
            self.model = None
            self.model_name = "load-error"
            self.status = "inference_error"
            self.is_loaded = False

    def categorize_label(self, label: str) -> str:
        clean = label.lower().strip()
        if clean in WILDLIFE_CLASSES:
            return "wildlife"
        elif clean in DOMESTIC_CLASSES:
            return "domestic"
        elif clean in HUMAN_CLASSES:
            return "human"
        elif clean in VEHICLE_CLASSES:
            return "vehicle"
        # Never automatically classify unknown objects as wildlife
        return "unknown"

    def detect(self, image_bytes: bytes) -> Tuple[List[DetectionItem], float, int, int]:
        """
        Runs object detection on image bytes.
        Fails with ModelNotReadyError if model is not loaded.
        Returns: (detections, inference_time_ms, image_width, image_height)
        """
        if self.status != "ready" or self.model is None:
            raise ModelNotReadyError(
                self.status,
                f"Wildlife AI model is not ready for inference. Current status: '{self.status}'."
            )

        start_time = time.perf_counter()
        
        image = Image.open(io.BytesIO(image_bytes))
        width, height = image.size
        detections: List[DetectionItem] = []

        results = self.model(
            image,
            conf=settings.confidence_threshold,
            iou=settings.iou_threshold,
            device=settings.device,
            verbose=False
        )

        for r in results:
            boxes = r.boxes
            for box in boxes:
                cls_id = int(box.cls[0].item())
                raw_label = r.names.get(cls_id, f"class_{cls_id}").lower()
                conf = float(box.conf[0].item())

                xyxy = box.xyxy[0].tolist()
                norm_box = BoundingBox(
                    x1=round(xyxy[0] / width, 4),
                    y1=round(xyxy[1] / height, 4),
                    x2=round(xyxy[2] / width, 4),
                    y2=round(xyxy[3] / height, 4),
                )

                # Map model category cleanly
                category = self.categorize_label(raw_label)
                
                # Filter unknown classes if class filtering is active
                if settings.filter_classes and category not in settings.filter_classes and raw_label not in settings.filter_classes:
                    continue

                label = "Person" if raw_label == "person" else raw_label.replace("_", " ").title()

                detections.append(DetectionItem(
                    label=label,
                    confidence=round(conf, 3),
                    category=category,
                    box=norm_box
                ))

        inference_time_ms = round((time.perf_counter() - start_time) * 1000, 2)
        return detections, inference_time_ms, width, height

detector = WildlifeDetector()
