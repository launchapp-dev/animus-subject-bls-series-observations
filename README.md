# animus-subject-bls-series-observations

BLS time-series observation subject backend plugin for Animus.

This plugin reads the public U.S. Bureau of Labor Statistics Public Data API and exposes each observation in a configured BLS series as a `bls.series_observation` subject. It defaults to `LNS14000000`, the civilian unemployment rate series.

## Install

```sh
animus plugin install launchapp-dev/animus-subject-bls-series-observations
```

## Use

```sh
animus subject list --kind bls.series_observation --limit 5 --json
```

```sh
animus subject get bls.series_observation:LNS14000000:2026:M04 --json
```

## Configuration

- `BLS_SERIES_OBSERVATIONS_API_URL`: optional BLS Public Data API base URL. Defaults to `https://api.bls.gov/publicAPI/v2`.
- `BLS_SERIES_OBSERVATIONS_SERIES_ID`: optional BLS series ID. Defaults to `LNS14000000`.
- `BLS_SERIES_OBSERVATIONS_SERIES_NAME`: optional display name for the configured BLS series.
- `BLS_SERIES_OBSERVATIONS_START_YEAR`: optional inclusive start year. Defaults to previous calendar year.
- `BLS_SERIES_OBSERVATIONS_END_YEAR`: optional inclusive end year. Defaults to current calendar year.
- `BLS_SERIES_OBSERVATIONS_MIN_VALUE`: optional local minimum numeric observation value filter.
- `BLS_SERIES_OBSERVATIONS_MAX_VALUE`: optional local maximum numeric observation value filter.
- `BLS_SERIES_OBSERVATIONS_LOCAL_QUERY`: optional local text query applied to observations after fetch.
- `BLS_SERIES_OBSERVATIONS_LIMIT`: optional maximum observation count from 1 to 100. Defaults to 24.

## Source

- BLS Data API overview: https://www.bls.gov/bls/api_features.htm
- BLS Public Data API signatures: https://www.bls.gov/developers/api_signature_v2.htm
