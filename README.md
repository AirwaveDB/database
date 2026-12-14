# AirwaveDB Database

This repository maintains station names, IDs, locations, languages, categories and source mappings. It does not store audio URLs.

**Looking for a stream?** [Choose a country](https://github.com/AirwaveDB/.github/blob/main/COUNTRIES.md) or open [Japan with stream URLs](https://raw.githubusercontent.com/AirwaveDB/api/main/v1/countries/jp.json). In each station's `streams` array, use `url` for audio. The station's `homepage` is its website.

## Data

Canonical data is stored as JSON under [`data/`](data/). See [Japan metadata](https://raw.githubusercontent.com/AirwaveDB/database/main/data/stations/JP.json) for an example.

- `data/stations/<CC>.json` — station metadata split by ISO 3166-1 alpha-2 country code where available
- `data/source_map.json` — upstream source identifiers mapped to stable AirwaveDB station IDs
- `data/redirects.json` — station ID redirects created when duplicate records are merged
- `data/countries.json` — country index and station counts
- `data/languages.json` — canonical language codes and station counts
- `data/language_aliases.json` — legacy/equivalent language codes mapped to canonical codes
- `data/categories.json` — normalized categories and station counts
- `data/index.json` — build metadata, source counts, and quality counters

Unknown or unclassified countries use `ZZ`.

Each `data/source_map.json` row's `country` is the canonical country of its
referenced `stationId`, including `ZZ`. It is not an independent upstream
country claim. Sources can disagree about country while sharing a stable
station ID; their `source` and `sourceId` are preserved unchanged. Stream
generation uses this canonical country to place endpoints in the same country
bucket as their station.

## Station schema

The canonical machine-readable schema is [`schema/station.schema.json`](schema/station.schema.json), using JSON Schema 2020-12.

```json
{
  "id": "awb_c89923852f31a58c4a4c",
  "name": "Example Radio",
  "country": "JP",
  "subdivision": null,
  "languages": ["ja"],
  "categories": ["news"],
  "tags": ["news", "talk"],
  "homepage": "https://example.com/",
  "favicon": "https://example.com/logo.png",
  "type": "public",
  "sourceCount": 2,
  "updatedAt": "2026-10-13T00:00:00Z"
}
```

`type` may be `public`, `community`, `college`, `internet`, or `null`. Missing metadata is kept as `null` or an empty array rather than guessed.

Categories and station types may be enriched from explicit upstream tags using conservative phrase matching. AirwaveDB does not infer language, category, or station type from country, station name, popularity, or other weak proxies. The generated quality counters make missing metadata visible instead of hiding it with plausible defaults.

### Language normalization

Station records use canonical language codes. Equivalent ISO 639-2 bibliographic/terminologic forms are normalized when there is an exact ISO 639-1 equivalent, for example:

```text
eng -> en
deu / ger -> de
jpn -> ja
fra / fre -> fr
spa -> es
```

Related but distinct language codes are not collapsed. For example, `cmn` is not silently rewritten to `zh`.

`data/language_aliases.json` preserves the accepted aliases so the public API can remain backwards-compatible with older language URLs.

## Public API

The [API](https://github.com/AirwaveDB/api#public-files) joins station and stream records by ID. Use an API snapshot when you need both: the source repositories update independently. The canonical filename uses uppercase (`data/stations/JP.json`), while the public country filename uses lowercase (`v1/countries/jp.json`).

## Sources

See [source details](SOURCES.md) and the [data notice](NOTICE.md). The automated import currently uses:

- [Radio Browser](https://www.radio-browser.info/)
- [verified-radio-streams](https://github.com/eyalev/verified-radio-streams)

Source records are normalized and de-duplicated before they are written to `data/stations/`. Stream endpoints are maintained separately in [`AirwaveDB/streams`](https://github.com/AirwaveDB/streams).

## Updates

The [sync workflow](.github/workflows/sync.yml) runs on a daily schedule. Check [data/index.json](https://raw.githubusercontent.com/AirwaveDB/database/main/data/index.json) for the actual snapshot time. A large unexpected reduction in the upstream dataset is rejected instead of replacing a healthy snapshot.

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before submitting station corrections or schema changes.

## License

Database files are released under [CC0 1.0](LICENSE). Station names, logos, websites, and other third-party material remain subject to their respective owners' rights.
