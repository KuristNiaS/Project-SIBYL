# Main · V4-A

- Default to gated dual GRUs with optional display stabilization. Keep V1 through V3 available for comparison.
- Share consent-based profiles across Simulation and Face tracking. Remove Story and Video data.
- Include the training pipeline, evaluation by actor and comparisons of three fusion heads.

# Project SIBYL v1.0

The first public package combines live face tracking, a fictional audiovisual display and an optional local profile manager. Start in Immersive, press **W** to switch to Workspace or choose Cinema to keep playback controls visible.

- English and Japanese UI, desktop controls and a compact layout.
- The QT panel stays visible after its opening animation. The preview and exported video share the same labels, visor arcs and corner gauges.
- Local video and camera preview, optional mic input and file export.
- Adaptive detection resolution, reusable overlay elements and short motion compensation for the tracking frame.
- V3 dual GRU, V2 MLP and V1 Ridge with switchable display scales.
- Search, sort, edit, tag and delete profiles in local SQLite. Existing profiles gain an empty tag when upgraded.
- Three synthesized notification tones with independent volume and minimum interval.
- Public media uses vector overlays and licensed performance footage. Source and distribution exclude personal data.

**Limits** · Shared audio across faces, imperfect tracking during occlusion and host-dependent performance. Headless Chrome testing showed dropped frames under load in both standard and Eco modes. A slow detector can temporarily leave the readout in Scanning. The simulation measures performance cues and cannot assess real people for crime or risk. Use consented footage only. See [credits](CREDITS.md) for attribution and noncommercial terms.
