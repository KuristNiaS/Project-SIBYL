// A classic worker lets MediaPipe load its local WASM glue via importScripts.
let detector, detailed;

async function init(mode) {
  detailed = mode === 'detail';
  const {FaceDetector, FaceLandmarker, FilesetResolver} =
    await import('./vendor/vision_bundle.mjs');
  const vision = await FilesetResolver.forVisionTasks('./vendor/wasm');
  const model = detailed ? 'face_landmarker.task' : 'blaze_face_short_range.tflite';
  const options = {
    baseOptions: {modelAssetPath: './models/' + model, delegate: 'CPU'},
    runningMode: 'IMAGE',
    minDetectionConfidence: 0.55,
  };
  detector = detailed
    ? await FaceLandmarker.createFromOptions(vision, {...options, numFaces: 4})
    : await FaceDetector.createFromOptions(vision, options);
}

function detect(bitmap) {
  const result = detector.detect(bitmap);
  if (detailed) {
    return result.faceLandmarks.map(landmarks => {
      const points = landmarks.map(p => [p.x, p.y]);
      const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      return {x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, points};
    });
  }
  return result.detections.map(({boundingBox: b, keypoints}) => ({
    x: b.originX / bitmap.width, y: b.originY / bitmap.height,
    w: b.width / bitmap.width, h: b.height / bitmap.height,
    points: keypoints.map(p => [p.x, p.y]),
  }));
}

onmessage = async ({data: {mode, bitmap, epoch, time}}) => {
  try {
    if (mode) {
      await init(mode);
      postMessage({ready: true});
      return;
    }
    const start = performance.now();
    const faces = detect(bitmap);
    postMessage({faces, epoch, time, ms: performance.now() - start});
  } catch (err) {
    postMessage({error: String(err)});
  } finally {
    bitmap?.close();
  }
};
