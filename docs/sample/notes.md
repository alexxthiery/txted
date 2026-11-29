# Mean-field theory of the Ising model

<!-- sec:intro -->
## Introduction

The Ising model assigns a spin $\sigma_i \in \{-1, +1\}$ to each site of a lattice.
Its energy is {{ the sum over neighbouring pairs [[say which lattice: square, or any graph?]] }} of the product of spins, plus the effect of an external field $h$.
Below a critical temperature the spins align and the material is magnetised.

<!-- eq:hamiltonian -->
$$
H(\sigma) = -J \sum_{\langle i, j \rangle} \sigma_i \sigma_j - h \sum_{i} \sigma_i
$$

<!-- sec:self-consistency -->
## Self-consistency

Replacing each neighbour by its mean $m = \langle \sigma \rangle$ gives a single-site problem.
The magnetisation then solves {{ $m = \tanh(\beta (J z m + h))$ [[derive this in two lines, do not just state it]] }}, where $z$ is the number of neighbours and $\beta = 1 / k_B T$.

1. Below the critical temperature there are three solutions.
2. Above it, only $m = 0$ remains.
3. At $T_c = J z / k_B$ the two regimes meet.

<!-- sec:exponents -->
## Critical exponents

Near $T_c$ the magnetisation vanishes as $m \sim (T_c - T)^{\beta}$.

<!-- tab:exponents -->
**Table 1.** Mean-field values of three exponents.

| Quantity | Symbol | Mean-field value |
|---|---|---|
| Magnetisation | $\beta$ | $1/2$ |
| Susceptibility | $\gamma$ | $1$ |
| Critical isotherm | $\delta$ | $3$ |

> Mean-field theory is exact in infinite dimension, and wrong in one dimension, where there is no transition at any positive temperature.

{{ The approximation ignores correlations [[one sentence on why this fails near the critical point]] }}: it replaces $\langle \sigma_i \sigma_j \rangle$ by $m^2$.

<!-- fig:magnetisation -->
![Magnetisation against temperature, at zero field.](figures/magnetisation.png)

The figure is drawn by [plot.py](plot.py), which solves the self-consistency equation by iteration.
