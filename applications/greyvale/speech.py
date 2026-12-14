"""Render understood English dialogue locally, one request per line."""
import base64
import io
import json
import sys
import textwrap
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from kittenml import KittenTTS2Tiny
from misaki.espeak import EspeakFallback

model = KittenTTS2Tiny(str(Path(__file__).parent / ".save/voices"), weights="int4", threads=2)
english = EspeakFallback(british=False)


def render(line):
    speed = {"urgent": 1.14, "solemn": 0.88, "warm": 0.96}.get(line.get("tone"), 1)
    lang, voice = model.resolve_voice(line["preset"])
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as stream:
        stream.setparams((1, 2, model.sample_rate, 0, "NONE", "NONE"))
        for part in textwrap.wrap(line["text"], width=180):
            sounds, _ = english(SimpleNamespace(text=part))
            if sounds:
                samples = model._chunk(lang, voice, sounds, speed, True)
                stream.writeframes((samples * 32767).astype("<i2").tobytes())
    return base64.b64encode(buffer.getvalue()).decode()


for request in sys.stdin:
    try:
        print(render(json.loads(request)), flush=True)
    except Exception as error:
        print(error, file=sys.stderr)
        print("", flush=True)
