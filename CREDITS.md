# Credits and distribution

Project SIBYL is an independent, noncommercial fan project inspired by PSYCHO-PASS. It has no affiliation with the creators of the series. The public distribution excludes anime screenshots, recordings of characters, and extracted dialogue. The release film shows software capture, original system diagrams, and a synthesized soundtrack. The English and Japanese interface uses the same code for analysis.

## Samples, model data and release film

The public film combines app frames rendered offline at 30 FPS with original graphics, a closing card in handwritten type and synthesized audio. The two-person segment uses motion interpolation for display. Detection runs on original video frames.

- [RAVDESS](https://doi.org/10.5281/zenodo.1188976) by Steven R. Livingstone and Frank A. Russo (2018). Four speech performances from actor 01 were excerpted, joined, resized and encoded as `web/av-demo.mp4`. The app draws an overlay. Performance ratings come from the [study](https://doi.org/10.1371/journal.pone.0196391) and its [S1 table](https://doi.org/10.1371/journal.pone.0196391.s004).
- [RAVDESS Facial Landmark Tracking](https://doi.org/10.5281/zenodo.3255102) by Riley Swanson, Steven R. Livingstone and Frank A. Russo (2019). The training pipeline converts coordinates to motion descriptors. The [training notes](training/README.md) identify the exact clips and changes.
- The RAVDESS adaptations, corresponding performance model weights, demo features, release film and accompanying screenshots are shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Keep this attribution with copies. The fictional HUD makes no claim about any performer.
- [Intel IoT DevKit Sample Videos](https://github.com/intel-iot-devkit/sample-videos/blob/master/head-pose-face-detection-female-and-male.mp4), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), bundled as `web/demo.mp4`. Excerpts are shown within the tracking and profiles screens of the release film. The app overlays graphics, and the film crops and retimes the screen recording. [License text](web/vendor/Intel-LICENSE.txt).

## Runtime components

- [MediaPipe Tasks Vision 0.10.21](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.21) from Google. Local JS and WASM with [Apache 2.0 notice](web/vendor/MediaPipe-LICENSE.txt). Model sources are [BlazeFace short range](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite) and [Face Landmarker](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task).
- [OpenCV Zoo](https://github.com/opencv/opencv_zoo) supplies the [YuNet](models/face_detection_yunet-LICENSE.txt) and [SFace](models/face_recognition_sface-LICENSE.txt) ONNX models. Their respective notices are included.
- The initial frontend was adapted from the supplied Sibyl project. Its contributors and all third-party creators retain their respective rights. No blanket software license is granted by this release.

## V4 training

V4 adds the song performances from RAVDESS and relative intensity supervision from [CREMA-D](https://github.com/CheyneyComputerScience/CREMA-D) by Houwei Cao et al. CREMA-D is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) with individual contents under [DbCL 1.0](https://opendatacommons.org/licenses/dbcl/1-0/). See the [training notes](training/README.md) for attribution, filtering and validation. The raw training sets are excluded.
