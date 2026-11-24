"""Shared paths for the atlas build scripts."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.environ.get("NV_BUILD", os.path.join(HERE, "build"))
SITE = os.path.abspath(os.path.join(HERE, "..", "..", "docs"))
os.makedirs(BUILD, exist_ok=True)
