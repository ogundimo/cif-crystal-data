"""Reproduce the manual's synthetic teaching scan with pinned RietX 1.4.0."""
import json
from pathlib import Path
from importlib.metadata import version
import numpy as np
import rietx as rx
from rietx.schemas.instrument import Geometry

assert version("rietx") == "1.4.0"
folder = Path(__file__).parent / "data"
structure = rx.Structure.from_cif(str(folder / "cif" / "9008678.cif"))
phase = structure.phases[0]
for axis in ("a", "b", "c"):
    getattr(phase.cell, axis).value = 5.64856
phase.scale.value = 0.01
instrument = rx.Instrument.debye_scherrer(1.5406, polarization=0.5)
instrument.geometry = Geometry(kind="bragg_brentano", goniometer_radius_mm=250)
instrument.zero_shift.value = 0.012
instrument.profile.w.value = 0.003
instrument.profile.x.value = 0.004
instrument.background.coefficients[0].value = 25
x = np.round(np.arange(15, 80.0001, 0.02), 2)
predicted = rx.Refinement(structure, instrument).predict(x)
counts = np.random.default_rng(22540).poisson(np.maximum(predicted, 0))
np.savetxt(folder / "NaCl-synthetic.xy", np.column_stack((x, counts)), fmt=["%.2f", "%d"])
print(json.dumps({"points":len(x),"min":int(counts.min()),"max":int(counts.max())}))
