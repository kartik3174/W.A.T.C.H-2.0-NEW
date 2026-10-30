# W.A.T.C.H Wildlife AI Inference Service

A high-performance FastAPI microservice designed for automated object detection, species classification, and wildlife conservation analytics.

---

## 1. Why a Dedicated Inference Service?

The physical IoT sensor node is an **AI-Thinker ESP32-CAM** (Tensilica Xtensa 32-bit LX6 dual-core @ 240MHz with 4MB PSRAM). While capable of capturing SVGA/UXGA frames and handling Wi-Fi network transmission, running modern multi-layer convolutional neural networks or Vision Transformers (e.g., YOLOv8, YOLOv9, MegaDetector) directly on microcontrollers is severely constrained by memory, floating-point throughput, and power dissipation.

**The W.A.T.C.H Pipeline:**
1. **Edge Node:** PIR sensor detects thermal movement.
2. **Snapshot:** ESP32-CAM captures high-quality OV2640 JPEG.
3. **Dispatch:** Image and sensor telemetry sent to the W.A.T.C.H backend.
4. **AI Inference:** Backend forwards image to this FastAPI service.
5. **Enrichment:** Extracted bounding boxes, species labels, and confidence metrics are saved to Cloud Firestore and reflected on the monitoring dashboard.

---

## 2. Generic COCO vs Wildlife-Specific Models

> **Crucial Distinction for Conservationists:**
> - **Standard Pretrained Models (e.g. YOLOv8 COCO):** Trained on common consumer datasets containing 80 classes. They can accurately recognize generic animals (`dog`, `cat`, `bird`, `horse`, `sheep`, `cow`, `elephant`, `bear`, `zebra`, `giraffe`, `person`). However, they do not distinguish specialized local wildlife such as coyotes, white-tailed deer, raccoons, badgers, or wild boars (often lumping them under "dog", "horse", or "sheep").
> - **Conservation Models (MegaDetector / iNaturalist / YOLO-Wildlife):** Specialized on camera-trap data with millions of images under camouflage conditions, night infrared illumination, and heavy occlusion.

This service abstracts the detector interface:
- By default, it operates with standard YOLO/configurable detector logic.
- To deploy a custom wildlife model, set `MODEL_PATH=weights/your_custom_model.pt` in `.env`.

---

## 3. Installation & Local Development

### Prerequisites
- Python 3.10+ (tested with Python 3.13)
- Virtual environment recommended

### Setup

```bash
# Navigate to the service directory
cd services/wildlife-ai

# Create and activate a virtual environment
py -m venv venv
venv\Scripts\activate   # Windows
# source venv/bin/activate # Linux/Mac

# Install dependencies
pip install -r requirements.txt

# (Optional) Install full PyTorch and Ultralytics for neural inference:
# pip install ultralytics torch torchvision
```

### Running the API Server

```bash
py -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The service will be accessible at:
- **API Documentation (Swagger UI):** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`
- **Model Info:** `http://localhost:8000/models`

---

## 4. API Endpoints

### `POST /detect`
Accepts a multipart form upload containing an image file.

**Sample Curl:**
```bash
curl -X POST "http://localhost:8000/detect" \
  -H "accept: application/json" \
  -H "Content-Type: multipart/form-data" \
  -F "image=@sample_deer.jpg"
```

**Sample Response:**
```json
{
  "success": true,
  "status": "completed",
  "model_name": "yolov8n-wildlife",
  "inference_time_ms": 34.2,
  "total_detections": 1,
  "detections": [
    {
      "label": "deer",
      "confidence": 0.92,
      "category": "wildlife",
      "box": {
        "x1": 0.15,
        "y1": 0.22,
        "x2": 0.85,
        "y2": 0.91
      }
    }
  ],
  "image_width": 800,
  "image_height": 600,
  "notes": null
}
```

---

## 5. Replacing Model Weights

1. Place your trained weights file (e.g. `wildlife_yolov8m.pt` or `megadetector_v5.onnx`) into `services/wildlife-ai/weights/`.
2. In `.env`, set:
   ```env
   MODEL_PATH=weights/wildlife_yolov8m.pt
   CONFIDENCE_THRESHOLD=0.50
   ```
3. Restart the service. The service will load the new weights and report `is_custom_wildlife: true`.
