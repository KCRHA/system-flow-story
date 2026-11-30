"""Per-group length-of-time stats shared by build_length.py and
build_length_by_exit.py. Durations are whatever the caller passes
(LengthOfTimeExperiencingHomelessness). class_days gives real days from
episode start, for bucketing the distribution by dates.
"""
import pandas as pd


def class_days(start: pd.Series, end) -> pd.Series:
    """Days from episode start to `end` (a date or Series), end minus
    start, for bucketing the distribution by real dates."""
    end = pd.to_datetime(end) if isinstance(end, pd.Series) else pd.Timestamp(end)
    return (end - pd.to_datetime(start)).dt.days


def _describe(values: pd.Series) -> dict:
    has = len(values) > 0
    return {
        "median_days": values.median() if has else None,
        "p25_days": values.quantile(0.25) if has else None,
        "p75_days": values.quantile(0.75) if has else None,
        "mean_days": values.mean() if has else None,
    }


def length_stats(group: pd.DataFrame | None, length_col: str) -> dict:
    """n and stats for one category's rows."""
    if group is None or group.empty:
        return {"n": 0, **_describe(pd.Series(dtype=float))}
    data = group[group[length_col].notna()]
    return {"n": len(data), **_describe(data[length_col])}
