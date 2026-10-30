# W.A.T.C.H Firebase Setup & Security Rules

This guide details how to configure Google Cloud Firestore and Firebase Storage for production deployment of the W.A.T.C.H platform.

---

## 1. Firebase Project Provisioning

1. Go to the [Firebase Console](https://console.firebase.google.com/) and click **Add Project**.
2. Name your project (e.g., `watch-wildlife-hub`).
3. (Optional) Enable Google Analytics and click **Create Project**.

---

## 2. Cloud Firestore Configuration

1. In the Firebase console left menu, navigate to **Build > Firestore Database**.
2. Click **Create Database**.
3. Select **Production Mode** and choose a geographic region close to your field deployments (e.g., `nam5` (us-central) or `eur3` (europe-west)).
4. Click **Create**.

### Suggested Firestore Collections:
- `devices/`: Document ID is `deviceId` (e.g., `WATCH-CAM-001`). Contains device metadata, status, IP, lastSeen.
- `sensorReadings/`: Time-series readings from DHT11 sensors.
- `motionEvents/`: High-resolution events triggered by PIR motion, with references to images and AI predictions.
- `wildlifeDetections/`: Index of classified species for rapid analytics queries.
- `alerts/`: Notification queue for out-of-boundary temperature, offline devices, or motion alerts.
- `settings/`: Platform-level configurations, threshold rules, and user preferences.

### Cloud Firestore Security Rules (`firestore.rules`):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    
    // Helper function: Check if request is authenticated
    function isAuthenticated() {
      return request.auth != null;
    }
    
    // Devices: Authenticated users can read. Writes restricted to server-side Admin SDK
    match /devices/{deviceId} {
      allow read: if true; // Public read for monitoring status or restrict to isAuthenticated()
      allow write: if false; // Only server-side Firebase Admin SDK can write
    }

    // Sensor Readings: Read-only for frontend; writes via server API
    match /sensorReadings/{readingId} {
      allow read: if true;
      allow write: if false;
    }

    // Motion Events: Read-only for frontend; writes via server API
    match /motionEvents/{eventId} {
      allow read: if true;
      allow write: if false;
    }

    // Alerts: Users can mark as read
    match /alerts/{alertId} {
      allow read: if true;
      allow update: if isAuthenticated() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['read']);
      allow create, delete: if false;
    }
  }
}
```

---

## 3. Firebase Storage Configuration

1. In the Firebase console, go to **Build > Storage** and click **Get Started**.
2. Select your default bucket region and finish setup.
3. Organize files under the path: `/captures/{deviceId}/{eventId}.jpg`.

### Firebase Storage Security Rules (`storage.rules`):

```javascript
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // Images: Publicly readable for the monitoring gallery
    // Uploads must come through trusted server backend
    match /captures/{deviceId}/{imageName} {
      allow read: if true;
      allow write: if false; // Enforce uploads through backend API with validation
    }
  }
}
```

---

## 4. Generating Server-Side Service Account Credentials

To enable privileged operations (writing devices, telemetry, and uploading to Storage) without exposing credentials in client-side bundles:

1. In Firebase Console, click the **Gear Icon (Project Settings) > Service accounts**.
2. Select **Firebase Admin SDK** and click **Generate new private key**.
3. Download the JSON key file.
4. Open the JSON file and copy the values into your `.env.local` file:

```env
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxx@your-project-id.iam.gserviceaccount.com
# Keep newlines intact using literal \n in quotes:
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n"
FIREBASE_STORAGE_BUCKET=your-project-id.appspot.com
```

---

## 5. Local Development Without Firebase (Zero-Dependency Mode)

W.A.T.C.H includes an **abstracted in-memory storage provider**:
- If `FIREBASE_PROJECT_ID` is left empty or unset, the backend automatically logs:
  `[Firebase] No credentials detected. Operating in In-Memory / Demo Store mode.`
- All CRUD operations continue functioning seamlessly in memory during local testing and development.
