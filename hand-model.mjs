const version='0.10.21', base=`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${version}`;
const modelURL='https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export async function loadModel() {
  const {FilesetResolver, HandLandmarker} = await import(`${base}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${base}/wasm`);
  const options = {
    baseOptions: {modelAssetPath: modelURL},
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: .45,
    minHandPresenceConfidence: .45,
    minTrackingConfidence: .45
  };
  try {
    return await HandLandmarker.createFromOptions(files, {
      ...options, baseOptions: {...options.baseOptions, delegate: 'GPU'}
    });
  } catch {
    return HandLandmarker.createFromOptions(files, {
      ...options, baseOptions: {...options.baseOptions, delegate: 'CPU'}
    });
  }
}
