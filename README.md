# Project SIBYL · V4-A

[中文说明](README.zh-CN.md) · [Release notes](CHANGELOG.md) · [Credits](CREDITS.md) · [Model report](training/README.md)

![Project SIBYL title frame](docs/cover.png)

A local desktop browser app for face tracking, audiovisual performance visualization and optional, consent-based profiles. The display is inspired by science fiction. The fictional number represents a visual effect driven by changes in movement and sound. It cannot establish criminal intent, mental state or real-world risk.

## V4-A is the default on main

Two GRUs estimate facial and vocal performance intensity separately. A learned gate blends their ratings. **Stable display** smooths the combined readout. Under **Mix**, you can compare V1 through V4 or switch to one input.

Across six actor-held-out folds and five seeds, mean absolute error on 1,437 RAVDESS speech clips fell from 0.4140 with V3 to 0.4051 with V4-A on a 1–5 scale. The paired interval includes zero. The clearer change was a 33% reduction in the 95th percentile of successive prediction changes. [Version comparison](training/versions/README.md) · [Fusion experiments](training/v4abc/README.md)

The v1.0 downloads and demo below document V3. Download the **main** branch for V4-A.

**[Watch the 89-second demo](https://github.com/KuristNiaS/Project-SIBYL/releases/download/v1.0/Project-SIBYL-v1.0-Architecture.mp4)** · [Chinese subtitles](https://github.com/KuristNiaS/Project-SIBYL/releases/download/v1.0/Project-SIBYL-v1.0-Architecture.zh-CN.srt) · [Original 63-second cut](https://github.com/KuristNiaS/Project-SIBYL/releases/download/v1.0/Project-SIBYL-v1.0.mp4)

In the V3 demo at **00:24**, the actor's clip splits into facial landmarks and an audio waveform. Follow both streams through the GRUs to the 103-input linear layer, then see the full architecture at **00:46**.

The film uses actual model output rendered offline at 30 FPS. The two-person sequence uses interpolation for playback only. Detection uses original frames. Live preview adjusts detection resolution to the workload and briefly extrapolates the motion of the overlay. Preview and in-app export frame rates depend on the device and its current load.

## Run on Windows

Install Python 3.10+ and a recent Chrome or Edge with WebGL 2 and OffscreenCanvas. Extract the complete ZIP, open PowerShell in the folder and run the following commands.

```powershell
python -m pip install -r requirements.txt
python server.py
```

Use **start.cmd** on subsequent launches. Open the loopback URL printed by the server if the tab does not appear. Close the tab and press Ctrl+C in the terminal to stop. The UI, model files, WASM and sample videos are bundled for offline use after setup. A dedicated GPU is optional.

## Start in Immersive

Move the pointer to reveal the controls. Press **W** to enter Workspace. **Esc** returns to Immersive. Cinema keeps the playback strip visible. **Space** plays or pauses, **F** toggles full screen and **A** returns to automatic face selection.

![Workspace capture](docs/workspace.png)

- Choose **Open video**, drag in a local video, or choose **Camera**. Audio capture is optional. Stop the camera to release it. Pausing alone keeps devices connected.
- Use **Mix** for input, model, display scale, system tones, interval and volume. Tones start disabled. The default minimum interval is ten seconds. Stable readings for the same track are required for 0.8 seconds.
- Use **Stats** for rate limits and Eco. Eco caps analysis at 384 pixels and 6 samples per second. Tracking speed depends on the host, video and lighting. Temporary IDs can change after occlusions.
- **Export** replays the source from the beginning at normal speed. Keep the tab in front. Save the result before closing the dialog. Local files only. Long exports consume memory. Capture timing may differ from preview.
- The public build uses vector overlays and original synthesized tones. No anime footage, soundtrack, voice samples or private database files are included.

## Profiles and privacy

Use **Profiles** to search by ID, name or tag, sort by visits or last seen, edit or delete. Use **Simulation** or **Face tracking** to enroll a clear face with informed consent. Auto-enrollment is off by default. Switching sources turns it off. Matching against saved profiles is active in both modes. Similar faces may be confused. This is unsuitable for access control.

Local SQLite stores face embeddings, optional labels and visit information in `data/people.sqlite3` without application-level encryption. A face crop is sent only to your loopback server for enrollment or matching. The app does not save the crop. Never share the data directory. Simulation uses temporary tracks and keeps scores separate from profiles. The sound track is shared across visible actors.

## V3 architecture in the demo

[![Facial motion and voice enter separate GRUs. Their states and window statistics form a 103-feature vector for acting intensity regression.](docs/figures/SIBYL-V3-EN.png)](docs/figures/SIBYL-V3-EN.pdf)

[Vector PDF](docs/figures/SIBYL-V3-EN.pdf) · [Editable SVG](docs/figures/SIBYL-V3-EN.svg) · [中文图解](docs/figures/SIBYL-V3-ZH.png) · [Caption and data credits](docs/figures/Captions.md)

Each GRU reads 16 aligned time steps from the last 3.2 seconds. The readout combines 80 features from the two hidden-state sequences with 23 window statistics. A single fully connected layer (103 → 1) estimates perceived acting intensity on a 1–5 scale. The V2 MLP is a separate model option. A display function converts the smoothed rating into a fictional index.

The example traces use one RAVDESS performance from the training set. The figure is shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

## Architecture

```text
Local video / camera
  ├── Browser worker → MediaPipe → temporary tracks → overlay
  ├── Face motion + Web Audio → 3.2 s window → dual GRU → HUD + cues
  └── Shared profiles → loopback Python → YuNet + SFace → SQLite
```

Studio performances may not generalize to conversational video.

## Development

From the project root with Node.js 18+ and the Python requirements installed, run the checks below. The browser probe uses a temporary database and the bundled demo. Set the CHROME environment variable to override the Chrome executable.

```powershell
node --test tests/*.test.*
python -B -m unittest discover -s tests -v
python -B tests/benchmark_v2.py
```

See [credits and distribution terms](CREDITS.md) before reusing any material. This is an independent noncommercial fan project.
