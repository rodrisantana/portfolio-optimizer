"""Portfolio optimisation and planning toolkit for ETFs, ETCs and index funds."""

from __future__ import annotations

__all__ = ["Constraints", "GroupLimit", "Portfolio", "PortfolioOptimizer"]
__version__ = "2.1.0"


def __getattr__(name: str):
    # Lazy so that light modules (profile, goals, catalog) import without pulling in SciPy and pandas.
    if name in __all__:
        from . import optimizer
        return getattr(optimizer, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
