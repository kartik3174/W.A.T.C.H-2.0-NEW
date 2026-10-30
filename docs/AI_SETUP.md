# W.A.T.C.H Wildlife AI Model Setup & Tuning

This guide covers model selection, dataset sourcing, transfer learning, and production deployment of the W.A.T.C.H AI inference pipeline.

---

## 1. Model Ecosystem Overview

| Model Architecture | Strengths | Target Deployment | Inference Latency |
|---|---|---|---|
| **YOLOv8n (Nano)** | Ultra-lightweight, 3.2M params | CPU Edge / Raspberry Pi 5 / Mini-PC | ~15-25 ms (CPU) |
| **YOLOv8s / YOLOv8m** | Higher mAP on small animals (birds, rodents) | GPU Edge / Jetson Orin Nano / Cloud Server | ~6-12 ms (GPU) |
| **MegaDetector v5** | Gold-standard for camera traps (Microsoft AI for Earth) | High-volume batch processing | ~50-80 ms |
| **Custom YOLO-Wildlife** | Specialized on local regional fauna (deer, elk, coyote) | Real-time field station server | ~20 ms |

---

## 2. Training a Custom Wildlife Model

Standard COCO models identify generic "dog", "horse", or "bird", but fail to distinguish elusive or camouflaged regional species. To train a model on your specific wildlife corridor:

### Step 1: Obtain Camera-Trap Datasets
- **LILA BC (Labeled Information Library of Alexandria: Biology and Conservation):** Over 10 million labeled camera-trap images (includes Snapshot Serengeti, Caltech Camera Traps, Channel Islands, SWG Camera Traps).
- **Wildlife Insights (WWF / Conservation International):** High-quality biodiversity data.

### Step 2: Prepare `wildlife_dataset.yaml`
```yaml
path: /data/wildlife_data
train: images/train
val: images/val

names:
  0: deer
  1: coyote
  2: bear
  3: wolf
  4: fox
  5: wild_boar
  6: raccoon
  7: bird
  8: person
  9: domestic_animal
```

### Step 3: Run Transfer Learning via Ultralytics
```python
from ultralytics import YOLO

# Load a pretrained YOLOv8 model as backbone
model = YOLO("yolov8m.pt")

# Fine-tune on your wildlife camera trap dataset
results = model.train(
    data="wildlife_dataset.yaml",
    epochs=100,
    imgsz=640,
    batch=16,
    patience=20,
    device=0, # GPU device index
    project="watch-wildlife-models",
    name="yolov8m-regional-wildlife"
)
```

### Step 4: Export to ONNX or TensorRT (Optional for Production Speed)
```python
# Export for optimized inference engine
model.export(format="onnx", dynamic=True, simplify=True)
```

---

## 3. Configuring the Inference Service

Once your weights file (`best.pt`) is generated:

1. Copy the weights file to `services/wildlife-ai/weights/best.pt`.
2. Edit `services/wildlife-ai/.env`:
   ```env
   MODEL_PATH=weights/best.pt
   CONFIDENCE_THRESHOLD=0.50
   IOU_THRESHOLD=0.45
   DEVICE=cuda  # or 'cpu'
   ```
3. In `apps/web/.env.local`, point your backend to the AI service:
   ```env
   AI_SERVICE_URL=http://localhost:8000
   ```
4. Restart both the FastAPI service and the Next.js web application.

---

## 4. False-Positive Mitigation Strategies

Camera-trap PIR sensors frequently trigger on moving foliage, direct sunbeams, or wind gusts. To prevent filling the database with false positives:

1. **Dual Validation:** If PIR triggers but AI returns zero wildlife detections with confidence >= 0.40, the event is tagged as `empty_frame` or `foliage_trigger`.
2. **Confidence Gating:** Alerts are dispatched only when detections exceed `0.65` confidence.
3. **Temporal Cooldown:** The ESP32 firmware enforces a minimum 5-second cooldown between PIR triggers (`MOTION_COOLDOWN_MS`).
