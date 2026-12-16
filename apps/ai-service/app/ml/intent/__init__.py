"""V2 six-class intent classification module (AI-10)."""

from app.ml.intent.inference import (
    INTENT_CLASSES,
    IntentArtifactMissingError,
    IntentClassifierService,
)

__all__ = ["INTENT_CLASSES", "IntentArtifactMissingError", "IntentClassifierService"]
