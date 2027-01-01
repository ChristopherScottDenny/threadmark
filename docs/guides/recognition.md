---
title: Entity recognition
---

## Configure entity recognition

In the desktop app, open **Settings → Advanced → Entity recognition (NER)**.
Choose **Dictionary only** for Story Bible names, aliases and capitalized
phrases, or **GLiNER + dictionary** for additional offline model predictions.
Download the managed model once or provide your own compatible ONNX model
and tokenizer under **Model and runtime paths**. Use only trusted native
runtime libraries and restart after changing the library path.

Enter comma-separated labels and a minimum confidence from 0 to 1.
**Save NER settings** updates the user-level `settings.toml` shared with the
CLI. Run chapter analysis again to see the effects. Until you configure
entity extraction, the desktop app uses the managed model when installed.

## Live analysis

To change the delay, open **Settings → Advanced → Entity recognition (NER)**
and set **Live chapter analysis** to 0.5, 1 or 2 seconds of idle time.
Threadmark scans chapter paragraphs locally, reuses unchanged results and
keeps each split pane independent. This preference applies on this device.
Choose **Manual only** to turn off background analysis.

## Install the offline model

The dictionary is always available. Choose **Entities → ⚙ → Download GLiNER** to add local inference. This downloads the
[quantized GLiNER Small v2.1 model and tokenizer](https://huggingface.co/onnx-community/gliner_small-v2.1/tree/8142fb00740ccea973e64b1272949ff48653df5e)
(about 192 MB) into the application's local data folder under `models/`.
Both files are verified against pinned SHA-256 hashes. No manuscript data is
sent. In manual mode, run **Analyze chapter** again after installation. If the model fails,
the dictionary remains available and settings offer reinstallation.

See the [vault schema](https://christopherscottdenny.github.io/threadmark/schema/)
for chapter and Story Bible examples.
