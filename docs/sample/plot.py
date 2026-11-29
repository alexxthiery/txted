"""Draw figures/magnetisation.png: the mean-field magnetisation of the Ising model at zero field.

The magnetisation m solves m = tanh(m / t), with t = T / T_c; it is found by iteration.
Needs numpy and matplotlib:  python3 plot.py
"""

from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np


def magnetisation(t, steps=2000):
    """The non-negative solution of m = tanh(m / t)."""
    m = np.ones_like(t)
    for _ in range(steps):
        m = np.tanh(m / t)
    return m


t = np.linspace(0.02, 1.5, 600)
fig, ax = plt.subplots(figsize=(4.6, 2.8))
ax.plot(t, magnetisation(t), color="#3b5bdb", linewidth=2)
ax.axvline(1.0, color="0.6", linewidth=0.8, linestyle="--")
ax.set_xlabel("$T / T_c$")
ax.set_ylabel("$m$")
ax.set_xlim(0, 1.5)
ax.set_ylim(0, 1.05)
for side in ("top", "right"):
    ax.spines[side].set_visible(False)
fig.tight_layout()
fig.savefig(Path(__file__).parent / "figures" / "magnetisation.png", dpi=200)
