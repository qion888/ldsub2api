"""Captcha signing and local OCR support."""

from __future__ import annotations

import hashlib
import io
import re
import threading
from typing import Any, Callable

from .errors import CaptchaRecognizerUnavailable

CAPTCHA_CODE_PATTERN = re.compile(r"[A-Za-z0-9]{4}")


def captcha_sign(code: str, ip: str) -> str:
    inner = hashlib.md5(f"{code}{ip}".encode("utf-8")).hexdigest()
    return hashlib.md5(f"{inner}JING".encode("utf-8")).hexdigest()


def normalize_captcha_code(value: Any) -> str:
    code = re.sub(r"\s+", "", str(value or ""))
    return code if CAPTCHA_CODE_PATTERN.fullmatch(code) else ""


class CaptchaRecognizer:
    """Load the OCR model on first use and serialize model inference."""

    def __init__(self, classifier_factory: Callable[[], Any] | None = None) -> None:
        self._classifier_factory = classifier_factory
        self._classifier: Any = None
        self._lock = threading.Lock()

    def _load(self) -> Any:
        if self._classifier is not None:
            return self._classifier
        try:
            if self._classifier_factory is not None:
                classifier = self._classifier_factory()
            else:
                import ddddocr

                # The shop captcha mixes the four dark glyphs with noisy
                # pastel characters.  ddddocr's current model often returns
                # a plausible but incorrect four-character value, while the
                # legacy model remains tuned for this image format.
                try:
                    classifier = ddddocr.DdddOcr(show_ad=False, old=True)
                except TypeError:
                    # Keep compatibility with older ddddocr releases that do
                    # not expose the ``old`` model switch.
                    classifier = ddddocr.DdddOcr(show_ad=False)
        except Exception as exc:
            raise CaptchaRecognizerUnavailable("本地验证码识别组件未就绪") from exc
        self._classifier = classifier
        return classifier

    def recognize(self, image: bytes) -> str:
        candidates = self.recognize_candidates(image)
        return candidates[0] if candidates else ""

    @staticmethod
    def _saturated_foreground_png(image: bytes) -> bytes:
        """Keep the dark captcha glyphs while dropping the pale decoy text."""
        try:
            import cv2
            import numpy as np

            decoded = cv2.imdecode(np.frombuffer(image, dtype=np.uint8), cv2.IMREAD_COLOR)
            if decoded is None:
                return b""
            hsv = cv2.cvtColor(decoded, cv2.COLOR_BGR2HSV)
            foreground = cv2.inRange(
                hsv,
                np.array((0, 40, 0), dtype=np.uint8),
                np.array((179, 255, 180), dtype=np.uint8),
            )
            success, encoded = cv2.imencode(".png", 255 - foreground)
            return encoded.tobytes() if success else b""
        except Exception:
            return b""

    @staticmethod
    def _pil_variants(image: bytes) -> list[bytes]:
        """Build small, dependency-light variants for noisy shop captchas."""
        try:
            from PIL import Image, ImageEnhance, ImageOps

            source = Image.open(io.BytesIO(image)).convert("RGB")
            variants: list[bytes] = []
            gray = ImageOps.grayscale(source)
            for threshold in (120, 160, 200):
                binary = gray.point(lambda value, limit=threshold: 255 if value < limit else 0)
                output = io.BytesIO()
                binary.save(output, format="PNG")
                variants.append(output.getvalue())
            # Upscaling helps the classifier separate the dark glyphs from
            # the small pastel decoys without changing the source image.
            enlarged = ImageEnhance.Contrast(gray).enhance(1.8).resize(
                (source.width * 2, source.height * 2),
                Image.Resampling.LANCZOS,
            )
            output = io.BytesIO()
            enlarged.save(output, format="PNG")
            variants.append(output.getvalue())
            return variants
        except Exception:
            return []

    def recognize_candidates(self, image: bytes) -> list[str]:
        if not image:
            return []
        with self._lock:
            try:
                classifier = self._load()
            except CaptchaRecognizerUnavailable:
                raise
            except Exception:
                return []

            # A plausible four-character result is not necessarily correct:
            # the raw image contains pastel decoys that ddddocr can mistake
            # for glyphs. Keep every distinct candidate from the raw and
            # filtered images so the service can verify them against the
            # one-time challenge instead of trusting OCR shape alone.
            images = [image]
            filtered = self._saturated_foreground_png(image)
            if filtered and filtered != image:
                images.append(filtered)
            images.extend(self._pil_variants(image))
            # The source image retains stroke shape and case information more
            # reliably than thresholded variants. Give it a strong weight;
            # use processed images to break ties and recover faint glyphs.
            counts: dict[str, int] = {}
            first_seen: dict[str, int] = {}
            for image_index, candidate_image in enumerate(images):
                try:
                    value = normalize_captcha_code(classifier.classification(candidate_image))
                except Exception:
                    continue
                if value:
                    first_seen.setdefault(value, len(first_seen))
                    counts[value] = counts.get(value, 0) + (3 if image_index == 0 else 1)
        return sorted(counts, key=lambda value: (-counts[value], first_seen[value]))
